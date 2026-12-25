const HEART = 'M50 30C45 8 22 -1 10 9C-6 24 2 60 20 88C31 106 42 120 50 134C58 120 69 106 80 88C98 60 106 24 90 9C78 -1 55 8 50 30Z'
const VEINS = 'M50 30V128M50 32C40 26 28 18 16 16M50 32C60 26 72 18 84 16M50 44C38 44 22 42 8 36M50 44C62 44 78 42 92 36M50 62C40 66 26 68 14 66M50 62C60 66 74 68 86 66M50 82C43 88 34 92 25 92M50 82C57 88 66 92 75 92M50 102C46 107 42 110 38 111M50 102C54 107 58 110 62 111'

/** One caladium leaf: a coloured edge, a paler middle and veins. */
function Leaf({ edge, fill, vein, at }: { edge: string; fill: string; vein: string; at: string }) {
  return (
    <g transform={at}>
      <path d={HEART} fill={edge} />
      <path d={HEART} fill={fill} transform="translate(50 58) scale(0.84) translate(-50 -58)" />
      <path d={HEART} fill="#000" opacity="0.07" clipPath="inset(0 0 0 50%)" />
      <path d={VEINS} fill="none" stroke={vein} strokeWidth="2" strokeLinecap="round" />
    </g>
  )
}

/** Decoration for the green areas. */
export function Leaves() {
  return (
    <svg className="leaves" viewBox="0 0 260 240" aria-hidden>
      <path d="M150 260C150 190 168 130 196 90M150 260C140 210 112 190 92 170M150 260C170 220 200 200 226 190" fill="none" stroke="#3f7a57" strokeWidth="4" />
      <Leaf at="translate(150 -14) rotate(16 50 60) scale(1.12)" edge="#4f8f61" fill="#f8a5d0" vein="#c93f86" />
      <Leaf at="translate(182 92) rotate(-18 50 60) scale(1.02)" edge="#2f6a49" fill="#f3f7ee" vein="#3f7a57" />
      <Leaf at="translate(88 78) rotate(24 50 60) scale(0.86)" edge="#e06aa6" fill="#fbd3e7" vein="#d9468f" />
    </svg>
  )
}
