import Link from "next/link";
import LoginForm from "../components/login-form";
import AuthFrame from "../components/auth-frame";

export const metadata = {
  title: "Sign in | Hope Inc. ERP",
};

export default function LoginPage() {
  return (
    <AuthFrame title="Sign in to Hope Inc." description="Enter your work email and password to open your workspace." footer={<>New to the team? <Link href="/register">Create an account</Link></>}><LoginForm /></AuthFrame>
  );
}
