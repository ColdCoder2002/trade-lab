import Image from "next/image";

/** The bull-and-bear circle logo. */
export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  return <Image src="/brand/logo.jpg" alt="" width={72} height={72} priority className={`${className} rounded-full bg-white object-cover`} />;
}
