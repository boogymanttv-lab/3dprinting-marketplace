import 'server-only'
import { billing } from '@/lib/stripe'

// Preparation only. No public checkout or generation route calls this module.
// A future consent/price-confirmation UI must create the PaymentIntent using
// the existing billing context and a stable Stripe idempotency key.
export async function reservePaidStudioOperation(input:{
  owner:string;project:string;requestKey:string;paymentIntent:string;confirmedPriceCents:number;externalProcessingConsent:boolean
}){
  if(process.env.STUDIO_BILLING_ENABLED!=='true'||process.env.MESHY_GENERATION_ENABLED!=='true'||!input.externalProcessingConsent)throw new Error('Studio billing disabled')
  const {stripe,admin,live}=await billing()
  const payment=await stripe.paymentIntents.retrieve(input.paymentIntent)
  if(payment.livemode!==live||payment.status!=='succeeded'||payment.currency!=='eur'||
    payment.amount_received!==input.confirmedPriceCents||payment.metadata.product!=='studio_generation'||
    payment.metadata.owner_id!==input.owner||payment.metadata.project_id!==input.project||
    payment.metadata.request_key!==input.requestKey)throw new Error('Payment mismatch')
  const {data,error}=await admin.rpc('studio_reserve_operation',{
    p_owner:input.owner,p_project:input.project,p_key:input.requestKey,p_payment:payment.id,p_price:input.confirmedPriceCents
  })
  if(error||!data)throw new Error('Reservation rejected')
  return data as string
}
