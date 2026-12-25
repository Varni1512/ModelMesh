import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";

export function BrandLogo({ className }: { className?: string }) {
  const { theme } = useTheme();
  const src = theme === "dark" ? "/dark.png" : "/light.png";

  return (
    <img
      src={src}
      alt="ModelMesh"
      className={cn("h-10 w-auto shrink-0 object-contain", className)}
    />
  );
}
