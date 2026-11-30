import { VerifyForm } from "@/components/auth/verify-form";
import { getServerTranslations } from "@/lib/i18n/server";

export const metadata = {
  title: "Verify Account",
  description: "Verify your account to continue.",
};

export default async function VerifyPage() {
  const { t } = await getServerTranslations();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-heading-lg text-text-primary">
          {t("auth.verify.heading")}
        </h1>
        <p className="text-body-sm text-text-secondary">
          {t("auth.verify.subheading")}
        </p>
      </div>
      <VerifyForm />
    </div>
  );
}
