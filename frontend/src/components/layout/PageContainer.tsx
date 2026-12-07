// 페이지 틀 하나 (design-system-v2.md 4.6절). 화면마다 폭·여백·섹션 간격을 따로 정하지 않는다.
// - size="default": 최대 1440px (홈·설정·VOC·관리)
// - size="full": 전체 폭 (판정·대시보드·판정 이력처럼 표·그래프가 넓은 화면)
// - 좌우 여백 --page-px, 섹션 간격 --section-gap(기본) / --section-gap-lg(gap="lg")
import type { ReactNode } from "react";
import clsx from "clsx";

export default function PageContainer({ size = "default", gap = "md", className, children }: {
  size?: "default" | "narrow" | "full"; gap?: "md" | "lg"; className?: string; children: ReactNode;
}) {
  return (
    <div
      className={clsx("mx-auto flex w-full flex-col pt-6 pb-16",
        size === "default" && "max-w-[1440px]", size === "narrow" && "max-w-[960px]", className)}
      style={{ paddingInline: "var(--page-px)", gap: gap === "lg" ? "var(--section-gap-lg)" : "var(--section-gap)" }}
    >
      {children}
    </div>
  );
}
