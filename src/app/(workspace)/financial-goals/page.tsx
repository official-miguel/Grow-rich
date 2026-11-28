import { redirect } from "next/navigation";

/** Money goals now live on the Goals page (old links keep working). */
export default function FinancialGoalsRedirect() {
  redirect("/goals?type=money");
}
