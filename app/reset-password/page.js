import ResetPasswordForm from "../components/reset-password-form";
import AuthFrame from "../components/auth-frame";

export async function generateMetadata({ searchParams }) {
  const isInitialSetup = Object.hasOwn((await searchParams) || {}, "setup_token");
  return { title: `${isInitialSetup ? "Set password" : "Reset password"} | Hope Inc. ERP` };
}

export default async function ResetPasswordPage({ searchParams } = {}) {
  const isInitialSetup = Object.hasOwn((await searchParams) || {}, "setup_token");
  return (
    <AuthFrame title={isInitialSetup ? "Set password" : "Reset password"} description={isInitialSetup ? "Set your password to complete your approved registration. You’ll sign in once it is saved." : "Enter and confirm your new password. You’ll sign in again once it is saved."}><ResetPasswordForm isInitialSetup={isInitialSetup} /></AuthFrame>
  );
}
