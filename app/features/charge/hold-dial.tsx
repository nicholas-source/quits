import Svg, { Line } from 'react-native-svg'
import { Palette } from '@/constants/theme'

const TICKS = 60

/** A ring of 60 ticks; the lit arc is the share of the price hold still left. */
export function HoldDial({ c, size, left }: { c: Palette; size: number; left: number }) {
  const lit = Math.ceil(Math.max(0, Math.min(1, left)) * TICKS)
  return (
    <Svg width={size} height={size} viewBox="0 0 300 300" accessible={false}>
      {Array.from({ length: TICKS }, (_, i) => {
        const a = (i / TICKS) * Math.PI * 2 - Math.PI / 2
        const major = i % 5 === 0
        const r1 = major ? 124 : 129
        const on = i < lit
        return (
          <Line
            key={i}
            x1={150 + Math.cos(a) * r1}
            y1={150 + Math.sin(a) * r1}
            x2={150 + Math.cos(a) * 140}
            y2={150 + Math.sin(a) * 140}
            stroke={on ? (i === lit - 1 ? c.amber : c.ember) : c.text3}
            strokeOpacity={on ? 1 : 0.28}
            strokeWidth={major ? 2.4 : 1.6}
            strokeLinecap="round"
          />
        )
      })}
    </Svg>
  )
}
