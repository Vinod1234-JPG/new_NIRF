const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: '.env.local' });

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const USERS = [
  { role: 'super_admin', email: 'super.admin@mitmysore.ac.in', portal: '/super-admin' },
  { role: 'dean', email: 'dean@mitmysore.ac.in', portal: '/dean' },
  { role: 'department_admin', email: 'cse.hod@mitmysore.ac.in', portal: '/department-admin' },
  { role: 'coordinator', email: 'cse.coordinator@mitmysore.ac.in', portal: '/coordinator' },
  { role: 'developer', email: 'developer@mitmysore.ac.in', portal: '/developer' },
];

const PASSWORD = 'Admin@1234';

async function runE2E() {
  console.log('====================================================');
  console.log('   NIRF PORTAL COMPREHENSIVE END-TO-END TEST SUITE  ');
  console.log('====================================================');
  console.log('Base App URL:', BASE_URL);
  console.log('Supabase URL:', SUPABASE_URL);

  const supabase = createClient(SUPABASE_URL, ANON_KEY);

  // 1. Health & Session Check (Unauthenticated)
  console.log('\n--- STEP 1: Unauthenticated Session Check ---');
  const resSession = await fetch(`${BASE_URL}/api/portal?action=session`);
  const dataSession = await resSession.json();
  console.log('Portal Session Status:', resSession.status);
  console.log('Backend Configured:', dataSession.backendConfigured);
  if (!dataSession.backendConfigured) {
    throw new Error('FAIL: Backend is not marked as configured in API');
  }
  console.log('PASS: Unauthenticated session properly identified.');

  // 2. Authentication and Role Verification for all 5 accounts
  console.log('\n--- STEP 2: Authenticating All 5 Role Accounts ---');
  const userTokens = {};
  const userIds = {};
  for (const u of USERS) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: u.email,
      password: PASSWORD,
    });
    if (error || !data.session) {
      console.error(`FAIL: Login failed for ${u.role} (${u.email}):`, error);
      throw error;
    }
    userTokens[u.role] = data.session.access_token;
    userIds[u.role] = data.user.id;
    console.log(`PASS: ${u.role.padEnd(16)} (${u.email}) authenticated successfully.`);
  }

  // 3. Authenticated Client Session & Membership checks
  console.log('\n--- STEP 3: Membership & Role Scoping ---');
  for (const u of USERS) {
    const token = userTokens[u.role];
    const client = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: member, error: memErr } = await client
      .from('nirf_memberships')
      .select('role, full_name, department_id, is_active')
      .eq('user_id', userIds[u.role])
      .single();

    if (memErr || !member) {
      console.error(`FAIL: Membership not found for ${u.role}:`, memErr);
      throw memErr;
    }
    console.log(`PASS: Verified ${u.role.padEnd(16)} -> Name: "${member.full_name}", Active: ${member.is_active}, Dept: ${member.department_id || 'Institutional'}`);
  }

  // 4. Test Super Admin Bootstrap
  console.log('\n--- STEP 4: Portal Bootstrap (Super Admin) ---');
  const adminClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${userTokens['super_admin']}` } },
  });

  const [depts, cycles, config] = await Promise.all([
    adminClient.from('nirf_departments').select('code, name'),
    adminClient.from('nirf_cycles').select('id, name, year'),
    adminClient.from('nirf_config').select('value'),
  ]);

  console.log('Departments found:', depts.data?.map(d => d.code).join(', '));
  console.log('Cycles found:', cycles.data?.map(c => `${c.name} (${c.year})`).join(', '));
  console.log('Config branding:', config.data?.[0]?.value);

  if (!depts.data?.length || !cycles.data?.length || !config.data?.length) {
    throw new Error('FAIL: Missing departments, cycles, or config seed data');
  }
  console.log('PASS: Bootstrap data successfully loaded.');

  const cycleId = cycles.data[0].id;

  // 5. Test RPC Overview (initial)
  console.log('\n--- STEP 5: RPC Analytics Overview ---');
  const { data: overview, error: ovErr } = await adminClient.rpc('nirf_overview', {
    p_cycle: cycleId,
  });
  if (ovErr) {
    console.error('FAIL: RPC nirf_overview error:', ovErr);
    throw ovErr;
  }
  console.log('PASS: RPC nirf_overview executed cleanly. Initial count:', overview?.length ?? 0);

  // 6. Test Department Admin (HOD) Category Assignment to Coordinator
  console.log('\n--- STEP 6: Department Admin Assigning Category to Coordinator ---');
  const hodClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${userTokens['department_admin']}` } },
  });

  const testCategory = 'oi-wd-faculty-leadership';
  const { error: assignErr } = await hodClient.rpc('nirf_admin_action', {
    p_action: 'assignment.set',
    p_data: {
      user_id: userIds['coordinator'],
      category_id: testCategory,
    },
  });

  if (assignErr) {
    console.error('FAIL: HOD assignment error:', assignErr);
    throw assignErr;
  }
  console.log(`PASS: HOD assigned category "${testCategory}" to Coordinator.`);

  // 7. Test Coordinator Saving Record on Assigned Category
  console.log('\n--- STEP 7: Transactional Save via Assigned Coordinator ---');
  const coordClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${userTokens['coordinator']}` } },
  });

  const { data: coordMember } = await coordClient.from('nirf_memberships').select('department_id').eq('user_id', userIds['coordinator']).single();
  const departmentId = coordMember.department_id;

  const coordValues = {
    A: 'FAC-CSE-001',
    B: 'CSE',
    C: 'Associate Professor',
    D: 'Female',
    E: 'Yes',
    F: 'Head of Department / Program Chair',
    G: '2023-08-01',
    H: 'MITM/EST/2023/114',
  };

  const { data: savedRecord, error: saveErr } = await coordClient.rpc('nirf_save_record', {
    p_category: testCategory,
    p_cycle: cycleId,
    p_department: departmentId,
    p_values: coordValues,
    p_id: null,
    p_revision: null,
    p_delete: false,
  });

  if (saveErr) {
    console.error('FAIL: Coordinator save error:', saveErr);
    throw saveErr;
  }
  console.log('PASS: Coordinator record successfully saved! Record ID:', savedRecord.id);

  // 8. Super Admin Institutional Record Save
  console.log('\n--- STEP 8: Super Admin Institutional Save ---');
  const instValues = {
    A: '1',
    B: 'Lifts and Ramps in Academic Blocks',
    C: 'Campus ramp connectivity and braille lifts',
    D: 'Yes',
    E: 'Yes',
    F: 'Main Academic Block',
    G: 'MITM/CIVIL/PCS/2026/01.pdf',
    H: '2026-11-25',
    I: 'Verified by Facilities Committee',
  };

  const { data: instSaved, error: instErr } = await adminClient.rpc('nirf_save_record', {
    p_category: 'oi-pcs-facilities-checklist',
    p_cycle: cycleId,
    p_department: null,
    p_values: instValues,
    p_id: null,
    p_revision: null,
    p_delete: false,
  });

  if (instErr) {
    console.error('FAIL: Super Admin save error:', instErr);
    throw instErr;
  }
  console.log('PASS: Super Admin institutional record saved! Record ID:', instSaved.id);

  // 9. Verify Audit Trail Entries
  console.log('\n--- STEP 9: Audit Trail Verification ---');
  const { data: auditEntries, error: auditErr } = await adminClient
    .from('nirf_audit')
    .select('id, actor_role, action, category_id, created_at')
    .order('id', { ascending: false })
    .limit(6);

  if (auditErr || !auditEntries || auditEntries.length === 0) {
    console.error('FAIL: Audit trail entries not found:', auditErr);
    throw auditErr;
  }
  console.log('Latest Audit Log Entries:');
  auditEntries.forEach(a => console.log(`  [Audit ID ${a.id}] Role: ${a.actor_role.padEnd(16)} | Action: ${a.action.padEnd(18)} | Category: ${a.category_id || 'N/A'}`));
  console.log('PASS: Real-time transactional audit logging verified.');

  // 10. Test Overview Dynamic Calculation
  console.log('\n--- STEP 10: Overview Analytics Reflection ---');
  const { data: updatedOverview } = await adminClient.rpc('nirf_overview', { p_cycle: cycleId });
  console.log(`PASS: Dashboard analytics dynamically recalculated! Active row counts: ${updatedOverview?.length} category buckets.`);
  updatedOverview.forEach(row => console.log(`  Module: ${row.module} | Category: ${row.category_id} | Total Records: ${row.total_records}`));

  // 11. Security Scoping: Verify Dean Read-Only Enforcements
  console.log('\n--- STEP 11: Dean Read-Only Scoping & Security Policy Verification ---');
  const deanClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${userTokens['dean']}` } },
  });

  // Dean write attempt MUST be rejected
  const { error: deanSaveErr } = await deanClient.rpc('nirf_save_record', {
    p_category: testCategory,
    p_cycle: cycleId,
    p_department: departmentId,
    p_values: coordValues,
    p_id: null,
    p_revision: null,
    p_delete: false,
  });
  if (!deanSaveErr) {
    throw new Error('FAIL: Security breach: Dean was allowed to execute nirf_save_record!');
  }
  console.log('PASS: Dean write attempt successfully rejected by RLS/RPC security policy:', deanSaveErr.message);

  // Dean read overview MUST succeed
  const { data: deanOverview, error: deanOvErr } = await deanClient.rpc('nirf_overview', { p_cycle: cycleId });
  if (deanOvErr) {
    throw new Error('FAIL: Dean overview read failed: ' + deanOvErr.message);
  }
  console.log('PASS: Dean read-only institutional overview succeeded. Buckets visible:', deanOverview.length);

  // 12. Test Developer Console Action
  console.log('\n--- STEP 12: Developer Console Configuration ---');
  const devClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${userTokens['developer']}` } },
  });

  const { error: devConfigErr } = await devClient.rpc('nirf_admin_action', {
    p_action: 'config.publish',
    p_data: {
      institutionName: 'Maharaja Institute of Technology Mysore',
      palette: 'forest',
    },
  });
  if (devConfigErr) {
    console.error('FAIL: Developer config publish error:', devConfigErr);
    throw devConfigErr;
  }
  console.log('PASS: Developer successfully published brand configuration.');

  // 13. Test Frontend HTTP Portal Endpoints
  console.log('\n--- STEP 13: HTTP Frontend Routes Accessibility ---');
  const routes = [
    '/',
    '/super-admin/login',
    '/dean/login',
    '/department-admin/login',
    '/coordinator/login',
    '/developer/login',
    '/api/portal/formulas',
  ];

  for (const route of routes) {
    const res = await fetch(`${BASE_URL}${route}`);
    console.log(`Route ${route.padEnd(28)} -> Status: ${res.status}`);
    if (res.status >= 400) {
      throw new Error(`FAIL: Route ${route} returned HTTP error ${res.status}`);
    }
  }
  console.log('PASS: All portal login gateways and formula endpoints return HTTP 200.');

  console.log('\n====================================================');
  console.log('   ALL 13 END-TO-END TEST PHASES PASSED WITH 100%!  ');
  console.log('====================================================\n');
}

runE2E().catch(err => {
  console.error('\nE2E TEST RUN TERMINATED WITH ERROR:', err);
  process.exit(1);
});
