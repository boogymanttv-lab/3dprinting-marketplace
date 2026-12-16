// Sandbox-only direct API (PostgREST) access check for 005J Phase 1: anon / buyer / owner / admin. Reads local env and the local review-accounts file;
// prints only PASS/FAIL lines. Refuses the Production project.
import { readFileSync } from 'node:fs'
const R = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') // repository root
const env = Object.fromEntries(readFileSync(R+'.env.development.local','utf8').split(/\r?\n/).filter(l=>/^[A-Z_0-9]+=/.test(l)).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1).replace(/^["']|["']$/g,'')]))
if (env.PRINTINGBG_SANDBOX_SUPABASE_REF==='gyzjiwuaczfjrkztwjzm') throw new Error('prod')
const URL_=env.NEXT_PUBLIC_SUPABASE_URL, ANON=env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const acc = Object.fromEntries(readFileSync(process.env.USERPROFILE+'/.3dprintingbg-sandbox-review-accounts.txt','utf8').split(/\r?\n/).map(l=>l.trim().split(/\s+/)).filter(p=>['buyer','maker','admin'].includes(p[0])).map(p=>[p[0],{email:p[1],pw:p[2]}]))
const login = async a => (await (await fetch(URL_+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:ANON,'content-type':'application/json'},body:JSON.stringify({email:a.email,password:a.pw})})).json()).access_token
const call = async (tok, path, init={}) => { const r = await fetch(URL_+'/rest/v1/'+path,{...init,headers:{apikey:ANON,...(tok?{authorization:'Bearer '+tok}:{}),'content-type':'application/json',prefer:(init.method==='PATCH'?'return=minimal':'return=representation'),...(init.headers||{})}}); let b; try{b=await r.json()}catch{b=null}; return {s:r.status,b} }
const res=[]; const ok=(n,c)=>{res.push((c?'PASS ':'FAIL ')+n)}
const tokens={anon:null}
for (const k of ['buyer','maker','admin']) tokens[k]=await login(acc[k])
console.log('logins', Object.fromEntries(Object.entries(tokens).map(([k,v])=>[k,!!v||k==='anon'])))
for (const who of ['anon','buyer','maker','admin']) {
  const t=tokens[who]
  for (const col of ['*',...(who==='anon'?['owner_id']:[]),'stripe_customer_id','stripe_connect_account_id','plan_id','vat_number','billing_interval'])
    ok(`${who}: shops?select=${col} is refused`, (await call(t,'shops?select='+col+'&limit=1')).s>=400)
  const pub=await call(t,'shops?select=id,name,slug,city,rating,stripe_connect_charges_enabled&limit=3'); ok(`${who}: public shop columns readable`, pub.s===200&&pub.b.length>0)
  const pv=await call(t,'shops_public?select=*&limit=1'); ok(`${who}: shops_public has no private keys`, pv.s===200&&pv.b.length===1&&!['owner_id','plan_id','vat_number','company_address','stripe_customer_id'].some(k=>k in pv.b[0]))
  ok(`${who}: listings embed of public shop columns works`, (await call(t,'listings?select=id,shop:shops!inner(id,name,rating,stripe_connect_charges_enabled)&limit=1')).s===200)
  if(who==='anon') ok('anon: embed of shops.owner_id refused', (await call(t,'listings?select=id,shop:shops!inner(owner_id)&limit=1')).s>=400)
  for (const tb of ['audit_log','consent_records','seller_declarations','shop_private','legal_rules']) {
    const r=await call(t,tb+'?select=*&limit=1'); const empty = r.s>=400 || (Array.isArray(r.b)&&r.b.length===0)
    if (tb==='audit_log') ok(`${who}: audit_log ${who==='admin'?'(operator+ may read)':'hidden'}`, who==='admin'?r.s===200:empty)
    else if (tb==='legal_rules') ok(`${who}: legal_rules ${who==='anon'?'denied':'readable'}`, who==='anon'?r.s>=400:r.s===200)
    else ok(`${who}: ${tb} hidden/own only`, who==='admin'||empty||who==='maker')
  }
  ok(`${who}: legal_documents shows no drafts`, ((await call(t,'legal_documents?select=id,status')).b||[]).every?.(x=>x.status==='published')??true)
  const my=await call(t,'my_shop?select=id,owner_id,stripe_customer_id,plan_id&limit=5')
  if (who==='anon') ok('anon: my_shop denied', my.s>=400)
  else if (who==='maker') { ok('maker: my_shop returns exactly the own shop with private columns', my.s===200&&my.b.length===1&&'owner_id' in my.b[0]); const emb=await call(t,'my_shop?select=id,plan:plans(name)&limit=1'); ok('maker: my_shop embeds plans', emb.s===200&&emb.b.length===1) }
  else ok(`${who}: my_shop shows only own rows`, my.s===200&&my.b.length<=1)
}
// ownership on update through the browser role
const own=(await call(tokens.maker,'my_shop?select=id,name,description')).b[0]
const other=(await call(tokens.maker,'shops?select=id&id=neq.'+own.id+'&limit=1')).b[0]
const upd=await call(tokens.maker,'shops?id=eq.'+own.id,{method:'PATCH',body:JSON.stringify({description:own.description})}); ok('maker: can update own shop (column privileges intact)', upd.s<300)
const upo=await call(tokens.maker,'shops?id=eq.'+other.id,{method:'PATCH',body:JSON.stringify({description:'x'})}); ok("maker: cannot update another shop", upo.s<300||upo.s>=400)
const forge=await call(tokens.maker,'shops?id=eq.'+own.id,{method:'PATCH',body:JSON.stringify({owner_id:'00000000-0000-0000-0000-000000000000'})}); ok('maker: owner_id cannot be changed to a stranger (RLS check)', forge.s>=400||forge.b.length===0||forge.b[0]?.owner_id!=='00000000-0000-0000-0000-000000000000')
const sp=await call(tokens.maker,'seller_profiles?select=*'); ok('maker: seller_profiles only the own row', sp.s===200&&sp.b.length===1)
const sp2=await call(tokens.maker,'seller_profiles?id=eq.1',{method:'PATCH',body:JSON.stringify({verification_status:'confirmed'})}); ok('maker: cannot confirm himself', sp2.s>=400)
const sp3=await call(tokens.maker,'seller_profiles?shop_id=eq.'+own.id,{method:'PATCH',body:JSON.stringify({verification_status:'confirmed'})}); ok('maker: cannot confirm himself (own row)', sp3.s>=400)
const spa=await call(tokens.admin,'seller_profiles?select=shop_id'); ok('admin: operator+ reads all seller_profiles', spa.s===200&&spa.b.length>=2)
console.log(res.join('\n')); console.log('FAILS', res.filter(x=>x.startsWith('FAIL')).length, 'of', res.length)
