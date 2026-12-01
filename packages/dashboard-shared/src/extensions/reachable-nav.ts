import type { ReactNode } from "react"

type NavChild = { to: string; label: string; translationNs?: string }

type NavParent = NavChild & { icon?: ReactNode; items?: NavChild[] }

/**
 * The entries the actor can open. Children of an entry they cannot open take
 * its place, or the pages they may see would have no link at all.
 */
export const keepReachableNavItems = (
  items: NavParent[],
  canReach: (item: { to: string }) => boolean
): NavParent[] =>
  items.flatMap((item): NavParent[] => {
    const children = item.items?.filter(canReach)

    return canReach(item)
      ? [{ ...item, items: children }]
      : (children ?? []).map((child) => ({ ...child, icon: item.icon }))
  })
