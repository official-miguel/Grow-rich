import { redirect } from "next/navigation";

/** Personal goals now live on the Goals page (old links keep working). */
export default function PersonalGoalsRedirect() {
  redirect("/goals?type=personal");
}
