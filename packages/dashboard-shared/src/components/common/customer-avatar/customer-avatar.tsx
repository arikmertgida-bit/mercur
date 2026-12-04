import { clx } from "@medusajs/ui"
import { Avatar as RadixAvatar } from "radix-ui"
import type { ReactNode } from "react"

import { toObjectPosition, type ImagePosition } from "../../../lib/image-position"

// Same look as @medusajs/ui <Avatar> (rounded), whose inner image is always
// object-center: a customer's photo has to honour the position they chose on
// the storefront, so the image takes it as object-position.
const ROOT_SIZES = {
  "2xsmall": "h-5 w-5",
  small: "h-7 w-7",
} as const

const INNER_SIZES = {
  "2xsmall": "txt-compact-xsmall-plus size-4",
  small: "txt-compact-small-plus size-6",
} as const

export type CustomerAvatarSize = keyof typeof ROOT_SIZES

export const CustomerAvatar = ({
  src,
  position,
  fallback,
  size = "small",
  className,
}: {
  src?: string | null
  position?: ImagePosition | null
  fallback?: ReactNode
  size?: CustomerAvatarSize
  className?: string
}): ReactNode => {
  const inner = clx("aspect-square rounded-full object-cover", INNER_SIZES[size])

  return (
    <RadixAvatar.Root
      className={clx(
        "shadow-borders-base bg-ui-bg-base flex shrink-0 items-center justify-center overflow-hidden rounded-full",
        ROOT_SIZES[size],
        className
      )}
    >
      {src && (
        <RadixAvatar.Image
          src={src}
          className={inner}
          style={{ objectPosition: toObjectPosition(position) }}
        />
      )}
      <RadixAvatar.Fallback
        className={clx(
          inner,
          "bg-ui-bg-component-hover text-ui-fg-subtle pointer-events-none flex select-none items-center justify-center"
        )}
      >
        {fallback}
      </RadixAvatar.Fallback>
    </RadixAvatar.Root>
  )
}
