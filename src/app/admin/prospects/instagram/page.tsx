import { redirect } from "next/navigation";

/** Moved: the Instagram list is now a daily sales page. Old links keep working. */
export default function InstagramQueuePage() {
  redirect("/admin/sales/instagram");
}
