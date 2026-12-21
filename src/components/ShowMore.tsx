"use client"

import { useState } from "react"

// Shows the first `initial` children; a button reveals the rest in place.
export function ShowMore({
  children,
  initial,
  moreLabel,
  lessLabel,
}: {
  children: React.ReactNode[]
  initial: number
  moreLabel: string
  lessLabel: string
}) {
  const [open, setOpen] = useState(false)
  const visible = open ? children : children.slice(0, initial)
  return (
    <>
      {visible}
      {children.length > initial && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="w-full py-2.5 text-sm font-medium text-accent hover:bg-surface-2/50 transition-colors"
        >
          {open ? lessLabel : moreLabel}
        </button>
      )}
    </>
  )
}
