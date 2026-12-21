// Meshy /openapi/v2/text-to-3d accepts up to 800 characters.
export const STUDIO_PROMPT_LIMIT=800
export function validStudioPrompt(value:unknown):value is string {
  return typeof value==='string'&&value.trim().length>0&&value.length<=STUDIO_PROMPT_LIMIT
}
