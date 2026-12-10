import Link from "next/link";
import ForgotPasswordForm from "../components/forgot-password-form";
import AuthFrame from "../components/auth-frame";

export const metadata = {
  title: "Reset password | Hope Inc. ERP",
};

export default function ForgotPasswordPage() {
  return (
    <AuthFrame title="Reset your password" description="Enter your work email and we’ll send you a link to choose a new password." footer={<Link href="/login">Back to sign in</Link>}><ForgotPasswordForm /></AuthFrame>
  );
}
