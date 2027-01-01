import "server-only";
import { notFound } from "next/navigation";
import { isAdminEmail } from "../env";
import { currentUser } from "../supabase/server";

/** 관리자 화면과 동작의 첫 줄에서 부른다. 관리자가 아니면 404. 돌려주는 이메일은 누가 했는지 기록에 쓴다. */
export async function requireAdmin(): Promise<string> {
  const user = await currentUser();
  if (!isAdminEmail(user?.email)) notFound();
  return user!.email!;
}
