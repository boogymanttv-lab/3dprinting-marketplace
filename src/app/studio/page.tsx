import type { Metadata } from 'next'
import StudioApp from '@/components/studio/StudioApp'
export const metadata:Metadata={title:'3DPrintingBG AI Studio',description:'Създавай и разглеждай 3D модели от текст или изображение в 3DPrintingBG AI Studio.'}
export default function StudioPage(){return <StudioApp />}
