import Link from "next/link";

type Props = { bukti: string; boss: boolean; href: string };

export function EvidenceDrop({ bukti, boss, href }: Props) {
  return (
    <section className="mt-5 flex w-full flex-col items-center">
      <div
        aria-hidden="true"
        className="relative h-[156px] w-full max-w-[300px]"
      >
        <div className="absolute bottom-0 left-1/2 h-[86px] w-[136px] -translate-x-1/2">
          <span className="absolute -top-2.5 left-2 h-4 w-12 rounded-t-lg bg-[#0B5E75]" />
          <span className="absolute inset-0 rounded-xl rounded-tl-none bg-[#0B5E75]" />
        </div>

        <div className="anim-evidence-file absolute left-1/2 top-0 w-[210px] rounded-xl border-[1.5px] border-line bg-white px-3.5 py-3 text-left shadow-[0_8px_20px_rgba(30,27,58,0.14)]">
          <span className="absolute -top-2 right-4 h-5 w-2.5 rounded-full border-2 border-[#94A3B8]" />
          <p className="font-display text-[11px] font-black uppercase tracking-wider text-[#0E7490]">
            {boss ? "Bukti penentu" : "Bukti baru"}
          </p>
          <p className="mt-1 text-[14px] font-semibold leading-snug">{bukti}</p>
        </div>

        <div className="anim-folder-bump absolute bottom-0 left-1/2 flex h-[64px] w-[148px] items-end justify-center rounded-xl bg-[#0E7490] pb-2.5">
          <span className="font-display text-[14px] font-black text-white">
            Berkas
          </span>
          <span className="anim-badge-pop absolute -right-2 -top-2 grid h-7 min-w-7 place-items-center rounded-full bg-[#F59E0B] px-1.5 font-display text-[13px] font-black text-white">
            +1
          </span>
        </div>
      </div>

      <div className="mt-3 anim-row-in" style={{ animationDelay: "2.6s" }}>
        <p className="font-display text-[15px] font-black text-[#0E7490]">
          Tercatat di berkas
        </p>
        <p className="mt-0.5 text-[15px] leading-snug">{bukti}</p>
        <Link
          href={href}
          className="mt-1.5 inline-flex min-h-11 items-center font-display text-[15px] font-black text-ind"
        >
          Lihat berkas
        </Link>
      </div>
    </section>
  );
}
