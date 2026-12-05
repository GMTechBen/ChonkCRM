import { useState } from "react";
import { ImageIcon, Upload, X, ChevronLeft, ChevronRight } from "lucide-react";
import { uploadImage } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const resolveImg = (u?: string) => (!u ? "" : u.startsWith("http") ? u : `${API_URL}${u}`);

/**
 * ImageGalleryEditor manages an ordered list of image URLs (the gallery). The
 * first image is the cover. Supports uploading multiple files at once (via the
 * shared uploadImage helper), removing, and reordering with left/right arrows.
 * The caller persists `value` as the entity's `images` array; the backend derives
 * the scalar `image_url` from images[0].
 */
export function ImageGalleryEditor({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const [uploading, setUploading] = useState(false);

  const onPick = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(ev.target.files ?? []);
    ev.target.value = ""; // allow re-selecting the same file(s)
    if (files.length === 0) return;
    setUploading(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        const { url } = await uploadImage(file);
        uploaded.push(url);
      }
      onChange([...value, ...uploaded]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const remove = (i: number) => onChange(value.filter((_, idx) => idx !== i));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= value.length) return;
    const next = value.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((url, i) => (
            <div key={`${url}-${i}`} className="relative overflow-hidden rounded-lg border">
              <img src={resolveImg(url)} alt="" className="h-24 w-32 object-cover" />
              {i === 0 && <Badge className="absolute left-1.5 top-1.5" variant="success">Cover</Badge>}
              <button type="button" onClick={() => remove(i)} title="Remove image"
                className="absolute right-1.5 top-1.5 rounded-md bg-background/90 p-1 text-foreground shadow-sm hover:bg-background">
                <X className="h-3.5 w-3.5" />
              </button>
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-background/80 px-1 py-0.5">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} title="Move left"
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30">
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === value.length - 1} title="Move right"
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30">
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <label className="flex h-20 w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed text-sm text-muted-foreground transition-colors hover:bg-accent">
        {uploading ? <><Upload className="h-5 w-5 animate-pulse" /> Uploading…</> : <><ImageIcon className="h-5 w-5" /> {value.length > 0 ? "Add more images" : "Add images"}</>}
        <input type="file" accept="image/*" multiple className="hidden" onChange={onPick} disabled={uploading} />
      </label>
    </div>
  );
}
