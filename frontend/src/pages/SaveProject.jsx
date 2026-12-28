import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function SaveProject(){
  const navigate=useNavigate()
  const busy=useRef(false)
  const [message,setMessage]=useState('Wissenslink übernehmen')
  const [manual,setManual]=useState(false)
  const repo=new URLSearchParams(location.hash.slice(1)).get('fundstueck') || ''
  const valid=/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_.-]{1,100}$/.test(repo)&&!['.','..'].includes(repo.split('/')[1])
  async function save(origin, title, summary){
    if(!valid||busy.current)return
    busy.current=true;setManual(false);setMessage('Speichere …')
    try{
      const {data:id,error}=await supabase.rpc('kv_save_fundstueck',{p_repo:repo,p_title:title,p_summary:summary,p_origin:origin})
      if(error||!id)throw Error()
      if(origin!=='manual'){
        try{window.opener?.postMessage({kind:'fund-saved',repo,id},origin)}catch{}
      }
      setMessage('In Knowledge gespeichert')
      try{void supabase.functions.invoke('knowledge-inbox',{body:{action:'preview',ids:[id]}}).then(()=>{},()=>{})}catch{}
      navigate('/wissen/link/'+id,{replace:true})
    }catch{
      busy.current=false;setMessage('Noch nicht gespeichert. Bitte Anmeldung prüfen und erneut versuchen.');setManual(true)
    }
  }
  useEffect(()=>{
    function receive(e){
      if(!window.opener||e.source!==window.opener||!e.origin.startsWith('https://')||e.data?.kind!=='fund-save'||e.data.repo!==repo)return
      if(typeof e.data.title!=='string'||typeof e.data.summary!=='string')return
      save(e.origin,e.data.title.slice(0,240),e.data.summary.slice(0,1600))
    }
    window.addEventListener('message',receive)
    if(valid)window.opener?.postMessage({kind:'fund-ready'},'*')
    const timer=setTimeout(()=>{if(!busy.current)setManual(true)},1600)
    return ()=>{clearTimeout(timer);window.removeEventListener('message',receive)}
  },[repo])
  return <main className="hub-page">
    <h1>{valid?message:'Ungültiger Projektlink'}</h1>
    {valid&&<p style={{overflowWrap:'anywhere'}}>https://github.com/{repo}</p>}
    {manual&&valid&&<button className="hub-button" onClick={()=>save('manual',repo,'GitHub-Projekt aus Fundstücke')}>Als Wissenslink speichern</button>}
    <button className="hub-button" onClick={()=>navigate('/',{replace:true})}>Zur Bibliothek</button>
  </main>
}
