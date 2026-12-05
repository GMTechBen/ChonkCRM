import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * ImageGallery renders a large hero image plus a thumbnail strip. Clicking a
 * thumbnail swaps the hero. Graceful degradation: renders nothing for 0 images,
 * and just the hero (no strip) for 1 image. Pass already-resolved absolute URLs.
 */
export function ImageGallery({ images, alt, className }: { images: string[]; alt?: string; className?: string }) {
  const list = images.filter(Boolean);
  const [active, setActive] = useState(0);
  if (list.length === 0) return null;
  const current = list[Math.min(active, list.length - 1)];

  return (
    <div className={cn("space-y-2", className)}>
      <div className="overflow-hidden rounded-xl border">
        <img src={current} alt={alt ?? ""} className="h-48 w-full object-cover sm:h-72" />
      </div>
      {list.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {list.map((url, i) => (
            <button key={`${url}-${i}`} type="button" onClick={() => setActive(i)}
              className={cn("overflow-hidden rounded-lg border transition-colors", i === active ? "border-primary ring-2 ring-primary/30" : "hover:border-primary/50")}>
              <img src={url} alt="" className="h-16 w-20 object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
