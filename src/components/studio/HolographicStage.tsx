'use client'

import styles from './holographic.module.css'

export default function HolographicStage({title,progress,detail,quiet,onRetry}:{
  title:string;progress?:number|null;detail?:string;quiet?:boolean;onRetry?:()=>void
}){
  return <div className={styles.stage}>
    {!quiet&&<div className={styles.scene} aria-hidden="true">
      <div className={styles.grid}/>
      <div className={styles.platform}/>
      <div className={styles.particles}/>
      <div className={styles.scanner}/>
    </div>}
    <div className={styles.copy}>
      <div role="status">
        {typeof progress==='number'&&Number.isFinite(progress)&&<span className={styles.percent}>{progress}%</span>}
        <p className="text-lg font-semibold">{title}</p>
        {detail&&<p className="mt-1 text-sm text-cyan-100/80">{detail}</p>}
      </div>
      {onRetry&&<button type="button" className="mt-4 rounded-lg border border-cyan-100/45 px-4 py-2 text-sm hover:bg-cyan-100/15" onClick={onRetry}>Опитай отново</button>}
    </div>
  </div>
}
