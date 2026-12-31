import { createUniqueId, type ComponentProps } from "solid-js"

// Julie CLI wordmark: five 4×3 block glyphs laid out on a 720×129 viewBox.
const path =
  "M72 28h72v12h-72ZM144 28h24v24h-24ZM144 52h24v24h-24ZM72 76h24v24h-24ZM96 76h72v12h-72ZM192 28h24v24h-24ZM264 28h24v24h-24ZM192 52h24v24h-24ZM264 52h24v24h-24ZM192 76h96v12h-96ZM312 28h24v24h-24ZM312 52h24v24h-24ZM312 76h96v12h-96ZM432 28h96v12h-96ZM456 52h48v24h-48ZM432 76h96v12h-96ZM552 28h24v24h-24ZM576 28h48v12h-48ZM624 28h24v24h-24ZM552 52h24v24h-24ZM576 52h72v12h-72ZM552 76h96v12h-96Z"

export function Wordmark(
  props: Pick<ComponentProps<"svg">, "class"> & { fade?: boolean; muted?: boolean; outline?: boolean },
) {
  const mask = createUniqueId()
  const maskGradient = createUniqueId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 720 129"
      fill="none"
      classList={{
        [props.class ?? ""]: !!props.class,
        "overflow-visible [&_path]:[vector-effect:non-scaling-stroke]": props.outline,
      }}
    >
      <g opacity={props.muted === false ? 1 : 0.6} class="[[data-color-scheme=dark]_&]:opacity-100">
        <g mask={props.fade === false ? undefined : `url(#${mask})`}>
          <g
            opacity={props.muted === false ? 1 : 0.16 * 0.7}
            fill={props.outline ? "none" : "currentColor"}
            stroke={props.outline ? "currentColor" : undefined}
            stroke-width={props.outline ? 1 : undefined}
          >
            <path pathLength={props.outline ? 1 : undefined} d={path} />
          </g>
        </g>
      </g>
      <defs>
        <mask id={mask} style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="129">
          <rect width="720" height="129" fill={`url(#${maskGradient})`} />
        </mask>
        <linearGradient id={maskGradient} x1="360" y1="68" x2="360" y2="129" gradientUnits="userSpaceOnUse">
          <stop stop-color="white" stop-opacity="0.7" />
          <stop offset="1" stop-color="white" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>
  )
}
