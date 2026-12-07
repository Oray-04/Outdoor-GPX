"use client";
import { useCallback, useState, type ImgHTMLAttributes } from "react";
import clsx from "clsx";

/** Image qui apparaît en fondu une fois chargée (le fond de son conteneur sert d'attente). */
export function FadeImg({ className, onLoad, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const [loaded, setLoaded] = useState(false);
  // image déjà chargée avant l'hydratation (cache, export statique) : affichée tout de suite
  const ref = useCallback((n: HTMLImageElement | null) => { if (n?.complete && n.naturalWidth) setLoaded(true); }, []);
  return <img ref={ref} {...rest} alt={rest.alt ?? ""} onLoad={(e) => { setLoaded(true); onLoad?.(e); }} className={clsx("transition-opacity duration-500 ease-out", loaded ? "opacity-100" : "opacity-0", className)} />;
}
