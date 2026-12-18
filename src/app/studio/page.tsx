import type { Metadata } from 'next'
import StudioApp from '@/components/studio/StudioApp'
export const metadata:Metadata={title:'3D Model Studio',description:'Прегледай, анализирай и подготви 3D модел за производство.'}
export default function StudioPage(){return <StudioApp />}
