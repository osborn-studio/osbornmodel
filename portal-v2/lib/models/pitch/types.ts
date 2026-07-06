/* Pitch 模型的纯类型定义（从 components/PitchStudio.tsx 逐字提取，结构不变）。 */

export interface Slide {
  title: string;
  bullets: string[];
  notes?: string;
}
export interface Deck {
  title: string;
  subtitle: string;
  slides: Slide[];
}
