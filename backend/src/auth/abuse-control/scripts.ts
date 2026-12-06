/** All scripts target one standalone Redis authority; multi-key Redis Cluster is excluded. */
/** Keep one policy active until all state created by its latest operation can expire. */
export const policyGuard = `
local origKeys = KEYS
local origArgv = ARGV
local policyKey = origKeys[#origKeys]
local fingerprint = origArgv[1]
local lifetime = origArgv[2]
local existing = redis.call('GET', policyKey)
if existing and existing ~= fingerprint then
  return {6, math.max(1, redis.call('PTTL', policyKey))}
end
redis.call('SET', policyKey, fingerprint, 'PX', lifetime)
local KEYS = {}
for i = 1, #origKeys - 1 do
  KEYS[i] = origKeys[i]
end
local ARGV = {}
for i = 3, #origArgv do
  ARGV[i - 2] = origArgv[i]
end
`;

export const sendScript = `
local ipOnly = ARGV[5] == '1'
if not ipOnly then
  local cooldown = redis.call('PTTL', KEYS[1])
  if cooldown == -1 then return {6, 1000} end
  if cooldown >= 0 then return {1, math.max(1, cooldown)} end
end
local startIdx = ipOnly and 3 or 2
local wait = 0
for i = startIdx, 3 do
  if redis.call('PTTL', KEYS[i]) == -1 then return {6, 1000} end
  if tonumber(redis.call('GET', KEYS[i]) or '0') >= tonumber(ARGV[i]) then
    wait = math.max(wait, math.max(1, redis.call('PTTL', KEYS[i])))
  end
end
if wait > 0 then return {2, wait} end
for i = startIdx, 3 do
  local n = redis.call('INCR', KEYS[i])
  if n == 1 then redis.call('PEXPIRE', KEYS[i], ARGV[4]) end
end
if not ipOnly then
  redis.call('SET', KEYS[1], '1', 'PX', ARGV[1])
end
return {0, ipOnly and 0 or tonumber(ARGV[1])}
`;

export const issueScript = `
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'generation', ARGV[1], 'failures', 0, 'consumed', 0)
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return {0, tonumber(ARGV[2])}
`;

export const challengeScript = `
local ttl = redis.call('PTTL', KEYS[1])
if ttl <= 0 then
  return {3, 0}
end
local generation = redis.call('HGET', KEYS[1], 'generation')
if ARGV[3] ~= 'begin' and generation ~= ARGV[1] then return {3, 0} end
if redis.call('HGET', KEYS[1], 'consumed') == '1' then return {4, 0} end
if tonumber(redis.call('HGET', KEYS[1], 'failures')) >= tonumber(ARGV[4]) then
  if KEYS[2] then redis.call('DEL', KEYS[2]) end
  return {5, ttl}
end
if ARGV[3] == 'begin' then
  if redis.call('HEXISTS', KEYS[1], 'busy') == 1 then return {6, ttl} end
  redis.call('HSET', KEYS[1], 'busy', ARGV[2])
  return {0, ttl, generation}
end
if redis.call('HGET', KEYS[1], 'busy') ~= ARGV[2] then return {6, ttl} end
if ARGV[3] == 'abort' then
  redis.call('HDEL', KEYS[1], 'busy')
  return {0, ttl}
end
if ARGV[3] == 'valid' then
  redis.call('HSET', KEYS[1], 'consumed', 1)
  redis.call('HDEL', KEYS[1], 'busy')
  if KEYS[2] then redis.call('DEL', KEYS[2]) end
  return {0, ttl}
end
redis.call('HDEL', KEYS[1], 'busy')
local failures = redis.call('HINCRBY', KEYS[1], 'failures', 1)
if failures >= tonumber(ARGV[4]) then
  if KEYS[2] then redis.call('DEL', KEYS[2]) end
  return {5, ttl}
end
return {7, 0}
`;

export const loginScript = `
local lock = redis.call('PTTL', KEYS[2])
if lock == -1 or redis.call('PTTL', KEYS[1]) == -1 then return {6, 1000} end
if lock >= 0 then return {8, math.max(1, lock)} end
local busyMs = tonumber(ARGV[6]) or tonumber(ARGV[4])
if ARGV[1] == 'begin' then
  if not redis.call('SET', KEYS[3], ARGV[2], 'NX', 'PX', busyMs) then
    return {6, math.max(1, redis.call('PTTL', KEYS[3]))}
  end
  return {0, 0}
end
if ARGV[1] == 'abort' then
  if redis.call('GET', KEYS[3]) == ARGV[2] then
    redis.call('DEL', KEYS[3])
    return {0, 0}
  end
  return {6, math.max(1, redis.call('PTTL', KEYS[3]))}
end
if redis.call('GET', KEYS[3]) ~= ARGV[2] then return {6, busyMs} end
redis.call('DEL', KEYS[3])
if ARGV[1] == 'valid' then
  redis.call('DEL', KEYS[1])
  return {0, 0}
end
local failures = redis.call('INCR', KEYS[1])
if failures == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[4]) end
if failures >= tonumber(ARGV[3]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[5])
  redis.call('DEL', KEYS[1])
  return {8, tonumber(ARGV[5])}
end
return {9, 0}
`;

export const ipQuotaScript = `
local counterCount = tonumber(ARGV[4])
local maxTtl = 0
for i = 1, counterCount do
  local ttl = redis.call('PTTL', KEYS[i])
  if ttl == -1 then return {6, 1000} end
  if tonumber(redis.call('GET', KEYS[i]) or '0') >= tonumber(ARGV[1]) then
    local remaining = ttl < 0 and math.max(1, tonumber(ARGV[2])) or math.max(1, ttl)
    maxTtl = math.max(maxTtl, remaining)
  end
end
if maxTtl > 0 then
  return {tonumber(ARGV[3]), maxTtl}
end
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return {0, 0}
`;

export const captureContactKeysScript = `
local out = {}
for i = 1, #KEYS do
  local k = KEYS[i]
  local t = redis.call('TYPE', k).ok
  if t == 'string' then
    table.insert(out, 'string')
    table.insert(out, redis.call('GET', k) or '')
    table.insert(out, tostring(redis.call('PEXPIRETIME', k)))
  elseif t == 'hash' then
    table.insert(out, 'hash')
    table.insert(out, redis.call('HGET', k, 'generation') or '')
    table.insert(out, tostring(redis.call('PEXPIRETIME', k)))
  else
    table.insert(out, 'none')
    table.insert(out, '')
    table.insert(out, '-2')
  end
end
return out
`;

export const clearCapturedKeysScript = `
local condCount = tonumber(ARGV[1])
for i = 1, condCount do
  local k = KEYS[i]
  local kind = ARGV[1 + (i - 1) * 3 + 1]
  local expectedVal = ARGV[1 + (i - 1) * 3 + 2]
  local expectedPexpiretime = tonumber(ARGV[1 + (i - 1) * 3 + 3])
  local t = redis.call('TYPE', k).ok
  local curPexpiretime = redis.call('PEXPIRETIME', k)
  if kind == 'hash' then
    if t == 'hash' and (redis.call('HGET', k, 'generation') or '') == expectedVal and curPexpiretime >= 0 and curPexpiretime == expectedPexpiretime then
      redis.call('DEL', k)
    end
  elseif kind == 'string' then
    if t == 'string' and (redis.call('GET', k) or '') == expectedVal and curPexpiretime >= 0 and curPexpiretime == expectedPexpiretime then
      redis.call('DEL', k)
    end
  end
end
for i = condCount + 1, #KEYS do
  redis.call('DEL', KEYS[i])
end
return 1
`;
