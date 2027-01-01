// 접속한 사람의 IP. X-Forwarded-For 의 앞쪽은 보내는 사람이 마음대로 적을 수 있으므로,
// 우리 앞의 프록시가 맨 뒤에 붙인 값부터 센다. Cloud Run 은 1개, 그 앞에 프록시를 하나 더 두면 2로 올린다.
import "server-only";

const HOPS = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);

export function clientIp(headers: Headers): string | null {
  const list = (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.at(-HOPS) ?? list[0] ?? null;
}
