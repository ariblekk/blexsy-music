import { useState } from "react";

export function CoverArt({ src, alt }: { src?: string | null; alt: string }) {
  const [previous, setPrevious] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  return (
    <div className="np-cover-art">
      {src && (loaded !== src ? loaded : previous) && <img src={(loaded !== src ? loaded : previous)!} alt="" aria-hidden="true" />}
      {src && <img
        key={src}
        src={src}
        alt={alt}
        className={loaded === src ? "np-cover-image is-loaded" : "np-cover-image"}
        onLoad={() => { setPrevious(loaded); setLoaded(src); }}
        onError={() => { setLoaded(null); setPrevious(null); }}
      />}
    </div>
  );
}
