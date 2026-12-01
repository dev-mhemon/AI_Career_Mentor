import { redirect } from "next/navigation";
import { getAuthenticatedHomeDestination } from "@/lib/auth/user";
import { RegisterForm } from "@/components/auth/register-form";
import { getServerTranslations } from "@/lib/i18n/server";

/**
 * Registration page — Server Component with route guard.
 *
 * Route protection:
 *  - Authenticated active ADMIN → /admin
 *  - Authenticated learner → /dashboard
 *  - Unauthenticated → show registration form
 */
export default async function RegisterPage() {
  const homeDestination = await getAuthenticatedHomeDestination();
  if (homeDestination) {
    redirect(homeDestination);
  }

  const { t } = await getServerTranslations();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-heading-lg text-text-primary">
          {t("auth.register.heading")}
        </h1>
        <p className="text-body-sm text-text-secondary">
          {t("auth.register.subheading")}
        </p>
      </div>
      <RegisterForm />
    </div>
  );
}
