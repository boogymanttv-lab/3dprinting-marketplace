// Only bounded machine codes cross the server/client boundary. Never store provider messages.
export function safeErrorToken(value:unknown):string|null {
  return typeof value==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(value)?value:null
}
export function providerFailure(value:unknown){
  const e=value&&typeof value==='object'?value as Record<string,unknown>:{}
  return {provider_error_code:safeErrorToken(e.code),provider_error_type:safeErrorToken(e.type)}
}
export type StudioFailure='content'|'copyright'|'public_person'|'inappropriate'|'moderation_unavailable'|
  'input'|'prompt'|'image'|'technical'|'network'|'payment'|'budget'|'service'|'expired'|'viewer'|'unknown'
export function failureCategory(code:string|null|undefined,type?:string|null):StudioFailure{
  switch(code){
    case 'provider_content_refused':case 'moderation_blocked':return 'content'
    case 'moderation_blocked_copyright':case 'moderation_blocked_ip':return 'copyright'
    case 'moderation_blocked_public_figure':return 'public_person'
    case 'moderation_blocked_nsfw':case 'moderation_blocked_violence':return 'inappropriate'
    case 'moderation_unavailable':return 'moderation_unavailable'
    case 'prompt_too_long':return 'prompt'
    case 'image_too_complex':case 'image_invalid':case 'input_file_invalid':return 'image'
    case 'insufficient_credits':case 'credit_limit_reached':case 'pending_task_limit_reached':
    case 'concurrent_task_limit_reached':case 'rate_limit_exceeded':case 'studio_budget':return 'budget'
    case 'payment_failed':return 'payment'
    case 'network_error':return 'network'
    case 'timeout':case 'queue_timeout':case 'server_error':return 'technical'
    case 'service_unavailable':return 'service'
    case 'model_expired':return 'expired'
    case 'viewer_failed':return 'viewer'
  }
  if(type==='moderation_blocked')return 'content'
  if(type==='invalid_input')return 'input'
  if(type==='service_unavailable')return 'service'
  if(type==='timeout'||type==='server_error')return 'technical'
  return 'unknown'
}
export const failureCopy:Record<StudioFailure,{title:string;description:string}>={
  content:{title:'Ограничено съдържание',description:'Заявката за създаване на 3D модел е отказана при автоматична проверка на съдържанието. Възможните причини включват авторски права, лицензионни ограничения или несъответствие с политиката за допустимо съдържание. Конкретната причина не е потвърдена.'},
  copyright:{title:'Ограничение за интелектуална собственост',description:'Проверката отчете ограничение, свързано с интелектуална собственост. Прегледайте правата си върху съдържанието.'},
  public_person:{title:'Ограничение за публична личност',description:'Проверката отчете ограничение за използването на образа на публична личност.'},
  inappropriate:{title:'Неподходящо съдържание',description:'Съдържанието е отказано според правилата за допустимо съдържание.'},
  moderation_unavailable:{title:'Проверката временно е недостъпна',description:'Заявката не може да бъде проверена в момента. Проверете статуса по-късно.'},
  input:{title:'Невалидни входни данни',description:'Прегледайте описанието или изображението преди нова заявка.'},
  prompt:{title:'Твърде дълго описание',description:'Описанието трябва да е до 800 символа.'},
  image:{title:'Невалидно изображение',description:'Изберете подходящо изображение с ясно видим обект.'},
  technical:{title:'Технически проблем',description:'Обработката не завърши. Проверете статуса преди нова заявка.'},
  network:{title:'Проблем с връзката',description:'Връзката прекъсна. Проверете историята преди нов опит.'},
  payment:{title:'Проблем с плащането',description:'Проверете статуса на плащането в историята.'},
  budget:{title:'Достигнат лимит',description:'Достигнат е лимит за използване. Проверете статуса или се свържете с поддръжката.'},
  service:{title:'Услугата временно е недостъпна',description:'Обработката е временно недостъпна. Проверете статуса по-късно.'},
  expired:{title:'Срокът за достъп е изтекъл',description:'Файловете вече не са достъпни за изтегляне.'},
  viewer:{title:'Прегледът не се зареди',description:'Моделът е генериран. Опитайте отново да заредите съществуващия файл.'},
  unknown:{title:'Операцията изисква проверка',description:'Причината за отказа не е потвърдена. Свържете се с поддръжката при нужда.'}
}
export function failureFinance(input:{credits:number|null;administrative:boolean;purchase?:{state:string;paid_at:string|null;refunded_cents:number|null;price_cents:number;refund_status:string|null}|null;purchaseLookupOk:boolean}){
  const p=input.purchase
  const messages:string[]=[]
  if(input.credits===0)messages.push('Не е използвана генерация.')
  if(input.purchaseLookupOk){
    if(!p&&input.administrative)messages.push('Няма извършено плащане.')
    else if(p?.refund_status==='succeeded'&&(p.refunded_cents??0)>=p.price_cents)messages.push('Платената сума е възстановена.')
    else if(p?.state==='refund_pending'||p?.refund_status==='pending')messages.push('Възстановяването на сумата се обработва.')
    else if(p&&!p.paid_at&&['expired','failed'].includes(p.state))messages.push('Няма записано плащане.')
    else messages.push('Финансовият статус подлежи на проверка.')
  }else messages.push('Финансовият статус подлежи на проверка.')
  return messages
}
