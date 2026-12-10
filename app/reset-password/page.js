import ResetPasswordForm from "../components/reset-password-form";
import AuthFrame from "../components/auth-frame";

export const metadata = {
  title: "Choose a new password | Hope Inc. ERP",
};

export default function ResetPasswordPage() {
  return (
    <AuthFrame title="Choose a new password" description="Enter and confirm your new password. You’ll sign in again once it is saved."><ResetPasswordForm /></AuthFrame>
  );
}
