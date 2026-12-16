// Loads a Production-guarded SQL file for the Sandbox: removes the transaction wrapper and the Production-only guards.
import fs from 'fs'
export const loadProductionSql = file => fs.readFileSync(`supabase/production/${file}`, 'utf8')
  .replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
  .replace("or to_regclass('public.billing_sandbox') is not null", '')
  .replace(/current_setting\('printingbg\.supabase_project_ref',true\) is distinct from 'gyzjiwuaczfjrkztwjzm'/, 'false')
