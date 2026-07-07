/** Decorative "fresh coat of paint" illustration for the update popup: skeleton
 *  rows being swept over by a green brush stroke. Self-contained (inline SVG),
 *  scales to its container via the viewBox — pass width through `className`.
 *  Transparent background: it sits directly on the popup surface. */
export function UpdateBrushArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 573 372"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="35.0977" y="77.2578" width="133.417" height="23.6435" rx="11.8218" fill="#262624" />
      <rect x="187.091" y="77.2578" width="206.037" height="23.6435" rx="11.8218" fill="#262624" />
      <rect x="35.0977" y="114.413" width="206.037" height="23.6435" rx="11.8218" fill="url(#paint0_linear_1059_1036)" />
      <rect x="264.778" y="114.413" width="97.9519" height="23.6435" rx="11.8218" fill="url(#paint1_linear_1059_1036)" />
      <rect x="35.0977" y="151.566" width="271.901" height="23.6435" rx="11.8218" fill="url(#paint2_linear_1059_1036)" />
      <rect x="33.4088" y="198.854" width="97.9519" height="23.6435" rx="11.8218" fill="#262624" />
      <path d="M484.564 108.179L473.539 184.148H149.94V108.179H484.564Z" fill="url(#paint3_linear_1059_1036)" stroke="url(#paint4_linear_1059_1036)" strokeWidth="3.37765" />
      <path d="M506.948 171.953C498 176.972 487.95 182.012 478.823 186.828L427.825 213.736C419.952 196.447 411.147 178.121 406.309 159.592C405.915 158.083 406.369 154.446 406.687 152.92C408.735 143.091 414.333 135.065 422.666 129.506C425.953 127.351 433.917 123.47 437.697 121.735C439.854 129.835 442.384 137.149 445.337 144.982C444.447 137.473 443.464 129.757 445.048 122.271C446.032 117.62 448.33 116.536 452.534 115.339C454.06 114.905 455.704 114.383 457.247 113.933C461.782 112.605 466.326 111.304 470.878 110.029C475.776 108.648 480.679 107.231 485.597 105.947C486.539 105.701 488.339 105.618 489.163 106.033C490.742 106.83 491.269 108.5 490.62 110.048C488.062 116.138 488.988 123.803 490.446 130.132C493.801 144.685 500.155 158.697 506.948 171.953Z" fill="url(#paint5_linear_1059_1036)" />
      <path d="M562.959 365.626C559.244 375.893 549.324 369.178 544.12 364.656C529.609 352.05 522.869 335.216 515.38 318.076C510.986 307.898 506.496 297.761 501.911 287.668C498.696 280.707 494.974 272.4 490.429 266.334C480.283 252.791 468.221 244.896 451.587 242.289C461.199 237.001 471.514 231.71 481.264 226.614C484.899 224.556 489.221 222.399 492.958 220.428L515.66 208.443C504.958 229.664 506.788 248.411 517.17 269.188C519.733 274.379 522.615 279.408 525.799 284.244C529.872 290.401 534.457 296.298 538.641 302.423C542.293 307.797 545.714 313.325 548.892 318.992C555.294 330.359 566.64 352.447 562.959 365.626Z" fill="#403B3F" />
      <path d="M520.806 198.231C518.047 199.818 514.579 201.529 511.727 203.035L494.053 212.372L441.629 240.036L430.655 219.255L509.806 177.422C513.457 183.847 517.345 191.597 520.806 198.231Z" fill="#403B3F" />
      <defs>
        <linearGradient id="paint0_linear_1059_1036" x1="241.134" y1="126.234" x2="123.761" y2="126.234" gradientUnits="userSpaceOnUse">
          <stop stopColor="#518B2E" />
          <stop offset="1" stopColor="#262624" />
        </linearGradient>
        <linearGradient id="paint1_linear_1059_1036" x1="326.42" y1="126.234" x2="206.513" y2="126.234" gradientUnits="userSpaceOnUse">
          <stop stopColor="#67EB18" />
          <stop offset="0.44126" stopColor="#518B2E" />
          <stop offset="1" stopColor="#43413D" />
        </linearGradient>
        <linearGradient id="paint2_linear_1059_1036" x1="278.288" y1="163.388" x2="170.204" y2="163.388" gradientUnits="userSpaceOnUse">
          <stop stopColor="#518B2E" />
          <stop offset="1" stopColor="#262624" />
        </linearGradient>
        <linearGradient id="paint3_linear_1059_1036" x1="391.187" y1="147.008" x2="175.928" y2="147.008" gradientUnits="userSpaceOnUse">
          <stop stopColor="#48782A" />
          <stop offset="1" stopColor="#262624" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="paint4_linear_1059_1036" x1="391.187" y1="147.008" x2="175.928" y2="147.008" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5AB125" />
          <stop offset="1" stopColor="#262624" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="paint5_linear_1059_1036" x1="434.375" y1="122.123" x2="463.073" y2="196.503" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9B9391" />
          <stop offset="1" stopColor="#FBF4EB" />
        </linearGradient>
      </defs>
    </svg>
  );
}
