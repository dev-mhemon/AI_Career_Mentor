import { redirect } from "next/navigation";
import { getAppUser } from "@/lib/auth/user";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { getServerTranslations } from "@/lib/i18n/server";

/**
 * Screen 05: Password Recovery page — Server Component enforcing route access.
 * Unauthenticated users request a recovery challenge; authenticated users redirect to dashboard.
 */
export default async function ForgotPasswordPage() {
  const user = await getAppUser();

  if (user) {
    redirect("/dashboard");
  }

  const { t } = await getServerTranslations();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-heading-lg text-text-primary">
          {t("auth.forgotPassword.heading")}
        </h1>
        <p className="text-body-sm text-text-secondary">
          {t("auth.forgotPassword.subheading")}
        </p>
      </div>
      <ForgotPasswordForm />
    </div>
  );
}
