const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: path.join(__dirname, '..', '.env.local') });

async function seed() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'super.admin@mitmysore.ac.in',
    password: 'Admin@1234'
  });
  if (authErr) {
    console.error('Auth error:', authErr);
    return;
  }
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: 'Bearer ' + authData.session.access_token } }
  });

  const sql = fs.readFileSync(path.join(__dirname, '..', 'SETUP_DATABASE.sql'), 'utf8');
  const lines = sql.split('\n').filter(l => l.startsWith('insert into public.nirf_categories'));
  
  const regex = /values\s*\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'(.+?)'\s*,\s*(\d+)\s*\)/;

  let inserted = 0;
  for (const line of lines) {
    const match = line.match(regex);
    if (!match) {
      console.log('Failed to match:', line.slice(0, 60));
      continue;
    }
    const [_, id, module, name, view_kind, scope, fieldsStr, capacity] = match;
    let fields;
    try {
      fields = JSON.parse(fieldsStr.replace(/''/g, "'"));
    } catch (e) {
      console.error('JSON parse error for', id, e.message);
      continue;
    }

    const { error } = await client.from('nirf_categories').upsert({
      id,
      module,
      name,
      view_kind,
      scope,
      fields,
      capacity: parseInt(capacity, 10)
    });
    if (error) {
      console.log('Error inserting', id, error);
      break;
    } else {
      inserted++;
    }
  }
  console.log('Successfully processed categories:', inserted);
  const { data: finalCats, error: catErr } = await client.from('nirf_categories').select('id, module');
  console.log('Total categories now in DB:', finalCats ? finalCats.length : null, 'Error:', catErr);
}

seed();
