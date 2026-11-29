import { apiGet } from "@/lib/api-server";

type Notice = { id: string; title: string; body: string };

export async function SiteNoticeBanner() {
  let notices: Notice[] = [];
  try {
    notices = await apiGet<Notice[]>("/api/notices");
  } catch {
    notices = [];
  }
  if (notices.length === 0) return null;
  return (
    <div className="border-b border-cta/30 bg-cta/10">
      <ul className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:px-5">
        {notices.map((notice) => (
          <li key={notice.id}>
            <p className="text-sm font-black text-foreground">{notice.title}</p>
            <p className="text-sm text-foreground/80">{notice.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
