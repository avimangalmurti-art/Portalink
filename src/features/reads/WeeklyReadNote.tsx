import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import { useNavigate } from 'react-router-dom';
import { useServices } from '../../contexts/ServicesContext';
import { useAuth } from '../../contexts/AuthContext';
import { useAccountQuery } from '../library/useAccountQuery';
import { currentWeek } from './readSignal';
import { Button } from '../../components/ui/Button';
import './reads.css';
import { motionMs, motionEase } from '../../presentation/motion/motion';
import { usePresentation } from '../../presentation/usePresentation';
import { useMobileScreenActive } from '../../presentation/mobile/MobileBackNavigation';
import { PORTALINK_SPLASH_EXIT_EVENT } from '../../app/splashLifecycle';
import weeklyEarthVideo from './weekly-earth-hq.mp4';
import weeklyEarthPoster from './weekly-earth-hq-poster.webp';
const dismissedSessions = new WeakMap<object, Set<string>>();
const enteredSessions = new WeakMap<object, Set<string>>();
/** Dismiss only for this login; readership itself always comes from D1. */
export function WeeklyReadNote({startupPending=false,startupAttempt=0,onStartupSettled}:{startupPending?:boolean;startupAttempt?:number;onStartupSettled?:(settled:boolean)=>void}={}){
  const {reads}=useServices(),auth=useAuth(),navigate=useNavigate();const week=currentWeek(new Date()),key=`portalink.reads.dismissed:${auth.user?.id??''}:${week}`;
  const isMobile=usePresentation()==='mobile';
  const screenActive=useMobileScreenActive();
  const fallbackSession=useRef({});
  const session=auth.loginSession??fallbackSession.current;
  const cardRef=useRef<HTMLElement>(null);
  const videoRef=useRef<HTMLVideoElement>(null);
  const entering=useRef<Animation|null>(null);
  const closing=useRef<Animation|null>(null);
  const closingTarget=useRef<HTMLElement|null>(null);
  useEffect(()=>()=>{
    const animation=closing.current;closing.current=null;animation?.cancel();
    const target=closingTarget.current;closingTarget.current=null;
    if(target){target.style.overflow='';target.style.pointerEvents='';}
  },[session,key]);
  const [,setDismissedKey]=useState<object|null>(null);
  const dismissed=dismissedSessions.get(session)?.has(key)??false;
  const load=useCallback(()=>reads?reads.list():Promise.resolve([]),[reads]);const state=useAccountQuery(load);
  const retry=useRef(state.retry);retry.current=state.retry;
  const previousAttempt=useRef(startupAttempt);
  useEffect(()=>{if(startupPending&&previousAttempt.current!==startupAttempt)retry.current();previousAttempt.current=startupAttempt;},[startupPending,startupAttempt]);
  const settled=!auth.user||dismissed||!state.loading;
  useEffect(()=>{onStartupSettled?.(settled);},[onStartupSettled,settled,startupAttempt]);
  const rows=state.data?.filter(row=>row.weekly.opened>0)??[],opened=rows.reduce((sum,row)=>sum+row.weekly.opened,0),finished=rows.reduce((sum,row)=>sum+row.weekly.finished,0);
  const visible=Boolean(auth.user&&!state.loading&&!state.error&&state.data&&(!isMobile||opened>0||finished>0));
  // Reserve the final layout, but avoid a visible flash before the first entry frame.
  useLayoutEffect(()=>{
    const card=cardRef.current;
    if(!isMobile||!screenActive||!visible||dismissed||!card||enteredSessions.get(session)?.has(key)||!motionMs('slow'))return;
    card.style.opacity='0';
    return()=>{card.style.opacity='';};
  },[isMobile,screenActive,visible,dismissed,session,key]);
  useEffect(()=>{
    if(!isMobile||!screenActive||!visible||dismissed||typeof window==='undefined'||typeof document==='undefined')return;
    const card=cardRef.current,video=videoRef.current;
    if(!card)return;
    let frame:number|null=null;
    let inView=typeof IntersectionObserver==='undefined';
    let awaitingSplash=Boolean(document.querySelector('[data-portalink-splash]'));
    const canReveal=()=>inView&&!document.hidden&&!awaitingSplash&&!closing.current&&!dismissedSessions.get(session)?.has(key)&&!card.closest('[inert], [hidden], [aria-hidden="true"], .screen-exit')&&!document.querySelector('[data-portalink-splash]');
    const reveal=()=>{
      frame=null;
      if(!canReveal()||enteredSessions.get(session)?.has(key))return;
      let keys=enteredSessions.get(session);if(!keys){keys=new Set();enteredSessions.set(session,keys);}keys.add(key);
      const duration=motionMs('slow');
      card.style.opacity='';
      if(!card.animate||!duration)return;
      const animation=card.animate([
        {opacity:0,transform:'translateY(-12px) scale(.99)'},
        {opacity:1,transform:'translateY(2px) scale(1)',offset:.8},
        {opacity:1,transform:'translateY(0) scale(1)'},
      ],{duration,easing:motionEase('enter')});
      entering.current=animation;
      const finish=()=>{if(entering.current===animation)entering.current=null;};
      void animation.finished.then(finish,finish);
    };
    const sync=()=>{
      const ready=canReveal();
      const duration=motionMs('slow');
      if(!ready||duration===0){const animation=entering.current;entering.current=null;animation?.cancel();}
      if(duration===0||enteredSessions.get(session)?.has(key))card.style.opacity='';
      else if(!entering.current)card.style.opacity='0';
      if(ready&&!enteredSessions.get(session)?.has(key)&&frame===null)frame=window.requestAnimationFrame(reveal);
      if(!ready&&frame!==null){window.cancelAnimationFrame(frame);frame=null;}
      // The full-resolution clip is never requested for reduced motion or WEB.
      // Offscreen and hidden Home views pause background decoding.
      if(video&&ready&&duration>0){
        if(!video.getAttribute('src'))video.src=weeklyEarthVideo;
        if(video.paused)void video.play().catch(()=>undefined);
      }else video?.pause();
    };
    const splashExited=()=>{awaitingSplash=false;sync();};
    const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
      inView=entries[0]?.isIntersecting??false;sync();
    },{threshold:.01});
    observer?.observe(card);
    const preference=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    preference?.addEventListener?.('change',sync);
    // App motion preferences are classes on the presentation/viewport ancestors.
    const appearance=typeof MutationObserver==='undefined'?null:new MutationObserver(sync);
    for(let element:HTMLElement|null=card;element;element=element.parentElement)appearance?.observe(element,{attributes:true,attributeFilter:['class','inert','hidden','aria-hidden']});
    document.addEventListener('visibilitychange',sync);
    window.addEventListener(PORTALINK_SPLASH_EXIT_EVENT,splashExited);
    sync();
    return()=>{
      observer?.disconnect();appearance?.disconnect();
      preference?.removeEventListener?.('change',sync);
      document.removeEventListener('visibilitychange',sync);
      window.removeEventListener(PORTALINK_SPLASH_EXIT_EVENT,splashExited);
      if(frame!==null)window.cancelAnimationFrame(frame);
      const animation=entering.current;entering.current=null;animation?.cancel();
      video?.pause();
    };
  },[isMobile,screenActive,visible,dismissed,session,key]);
  const dismiss=()=>{
    if(closing.current)return;
    const card=cardRef.current;
    const paint=entering.current&&card&&typeof getComputedStyle==='function'?getComputedStyle(card):null;
    const opacity=paint?.opacity??1,transform=paint?.transform??'translateY(0) scale(1)';
    const entrance=entering.current;entering.current=null;entrance?.cancel();
    videoRef.current?.pause();
    let keys=dismissedSessions.get(session);if(!keys){keys=new Set();dismissedSessions.set(session,keys);}keys.add(key);
    const duration=card?.closest('[data-presentation="mobile"]')?motionMs('base'):0;
    if(!card?.animate||!duration){setDismissedKey({});return;}
    const animation=card.animate([
      {height:`${card.getBoundingClientRect().height}px`,opacity,transform},
      {height:'0px',opacity:0,transform:'translateY(-4px) scale(.98)',paddingTop:'0px',paddingBottom:'0px',marginTop:'0px',marginBottom:'0px',borderWidth:'0px'},
    ],{duration,easing:motionEase('exit'),fill:'forwards'});
    closing.current=animation;
    closingTarget.current=card;
    card.style.overflow='hidden';card.style.pointerEvents='none';
    const finish=()=>{if(closing.current!==animation)return;closing.current=null;closingTarget.current=null;setDismissedKey({});};
    void animation.finished.then(finish,finish);
  };
  if(!auth.user||(dismissed&&!closing.current)||state.loading||state.error||!state.data||(isMobile&&opened===0&&finished===0))return null;
  return <aside ref={cardRef} data-ui-shape={isMobile?'row':undefined} className="reads-weekly" aria-label="This week">
    {isMobile&&<video ref={videoRef} className="reads-weekly-video" poster={weeklyEarthPoster} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} />}
    <small>This week</small>
    {isMobile ? <ul className="reads-weekly-metrics">
      <li>{opened} project opens.</li>
      <li>{finished} reads reached the end.</li>
    </ul> : <>
      <h2>{opened} project opens. {finished} reads reached the end.</h2>
      <p>{opened > 0 ? 'Your work is being read. These are anonymous tab counts, not identified people.' : 'Share your work and check back to see how it’s being read. Counts are anonymous, not identified people.'}</p>
    </>}
    <div>
      <Button onClick={() => navigate(rows.length === 1 ? `/insights?project=${rows[0].projectId}` : '/insights')}>See reads</Button>
      <Button variant="secondary" onClick={dismiss}>Dismiss</Button>
    </div>
  </aside>;
}
