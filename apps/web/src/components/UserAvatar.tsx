/** A person's avatar, or their initials when they have none (FR-008b). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

export function UserAvatar({
  name,
  image,
  size = 32,
}: {
  name: string;
  image: string | null;
  size?: number;
}) {
  const style = { width: size, height: size };
  if (image) {
    return <img src={image} alt="" style={style} className="rounded-full object-cover" />;
  }
  return (
    <span
      aria-hidden="true"
      style={{ ...style, fontSize: size * 0.4 }}
      className="inline-flex items-center justify-center rounded-full bg-accent/15 font-semibold text-accent"
    >
      {initials(name)}
    </span>
  );
}
