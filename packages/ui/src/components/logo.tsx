import { type ComponentProps } from "solid-js"

// Julie CLI mark geometry: a block `J` (top bar, right stem, bottom hook, left tick).
const mark = { top: "M4 0H16V4H4Z", stem: "M12 0H16V16H12Z", bottom: "M0 12H16V16H0Z", tick: "M0 8H4V16H0Z" }
const markPath = `${mark.top}${mark.stem}${mark.bottom}${mark.tick}`

export const Mark = (props: { class?: string }) => {
  return (
    <svg
      data-component="logo-mark"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 16 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path data-slot="logo-logo-mark-shadow" d="M4 16H0V12H4V8H8V16H4Z" fill="var(--icon-weak-base)" />
      <path data-slot="logo-logo-mark-j" d={markPath} fill="var(--icon-strong-base)" />
    </svg>
  )
}

export const Splash = (props: Pick<ComponentProps<"svg">, "ref" | "class">) => {
  return (
    <svg
      ref={props.ref}
      data-component="logo-splash"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 80 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M20 80H0V60H20V40H40V80H20Z" fill="var(--icon-base)" />
      <path
        d="M20 0H80V20H20ZM60 0H80V80H60ZM0 60H80V80H0ZM0 40H20V80H0Z"
        fill="var(--icon-strong-base)"
      />
    </svg>
  )
}

// Julie CLI wordmark: five 4×3 block glyphs on a 232×30 grid, wordmark split into two tones.
export const Logo = (props: { class?: string }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 232 30"
      fill="none"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
      <g>
        <path
          fill="var(--icon-base)"
          d="M0 0h30v5h-30ZM30 0h10v10h-10ZM30 10h10v10h-10ZM0 20h10v10h-10ZM10 20h30v5h-30ZM48 0h10v10h-10ZM78 0h10v10h-10ZM48 10h10v10h-10ZM78 10h10v10h-10ZM48 20h40v5h-40Z"
        />
        <path
          fill="var(--icon-strong-base)"
          d="M96 0h10v10h-10ZM96 10h10v10h-10ZM96 20h40v5h-40ZM144 0h40v5h-40ZM154 10h20v10h-20ZM144 20h40v5h-40ZM192 0h10v10h-10ZM202 0h20v5h-20ZM222 0h10v10h-10ZM192 10h10v10h-10ZM202 10h30v5h-30ZM192 20h40v5h-40Z"
        />
      </g>
    </svg>
  )
}
