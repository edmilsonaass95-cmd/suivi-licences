import { ShirtIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** Photo d'un article, ou un repère s'il n'en a pas. */
export function ArticlePhoto({
  url,
  alt,
  className,
}: {
  url: string | null;
  alt: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground",
        className ?? "size-10"
      )}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={alt} className="size-full object-cover" />
      ) : (
        <ShirtIcon className="size-1/2" />
      )}
    </span>
  );
}
