import RegisterForm from "../components/register-form";
import AuthFrame from "../components/auth-frame";

export const metadata = {
  title: "Create account | Hope Inc. ERP",
};

export default function RegisterPage() {
  return (
    <AuthFrame title="Join the workspace" description="Create your account. An administrator will review your access before you can begin."><RegisterForm /></AuthFrame>
  );
}
