import { notFound } from "next/navigation";
import { isAdminEmail } from "@/lib/env";
import { currentUser } from "@/lib/supabase/server";
import AdminNav from "../AdminNav";
import LeakCheck from "./LeakCheck";

export const dynamic = "force-dynamic";
export const metadata = { title: "유출 파일 검사" };

// 인터넷에서 발견한 폰트 파일을 올리면 숨은 주문번호로 누가 산 파일인지 찾는다. ADMIN_EMAILS 계정만.
export default async function LeakCheckPage() {
  const user = await currentUser();
  if (!isAdminEmail(user?.email)) notFound();
  return (
    <>
      <AdminNav />
      <h1>유출 파일 검사</h1>
      <p className="muted">발견한 폰트 파일을 올리면 파일에 숨은 주문번호를 읽어 산 사람을 찾아요. 올린 파일은 검사한 뒤 바로 지워요.</p>
      <LeakCheck />
      <h2>알아 둘 점</h2>
      <ul className="muted">
        <li>나오는 이름은 파일을 산 사람이에요. 파일을 도둑맞았을 수도 있으니, 결과만 보고 유출한 사람이라고 정하지 마세요.</li>
        <li>글자가 두세 개만 든 파일이나 윤곽을 다시 저장한 파일은 읽지 못할 수 있어요.</li>
        <li>이미지와 인쇄물은 검사할 수 없어요.</li>
      </ul>
    </>
  );
}
