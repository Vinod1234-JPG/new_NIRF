const fs = require('fs');
const path = require('path');

const setup = fs.readFileSync(path.join(__dirname, '..', 'SETUP_DATABASE.sql'), 'utf8');
const cats = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261124000005_source_categories.sql'), 'utf8');

const setupLines = setup.split('\n');

// Policies to drop if exist
const dropPolicies = [
  'drop policy if exists departments_read on nirf_departments;',
  'drop policy if exists members_read on nirf_memberships;',
  'drop policy if exists cycles_read on nirf_cycles;',
  'drop policy if exists categories_read on nirf_categories;',
  'drop policy if exists assignments_read on nirf_assignments;',
  'drop policy if exists records_read on nirf_records;',
  'drop policy if exists audit_read on nirf_audit;',
  'drop policy if exists config_read on nirf_config;',
  'drop policy if exists evidence_read on nirf_evidence;',
].join('\n');

const funcsAndGrants = setupLines.slice(46, 165).join('\n');

// Extract first 24 lines from source_categories
const catLines = cats.split('\n').slice(0, 24).filter(l => l.startsWith('insert into')).join('\n');

const fullSql = `-- ====================================================
-- FINAL NIRF DATABASE SYNC SCRIPT
-- Copy and paste EVERYTHING below into Supabase SQL Editor
-- ====================================================

${dropPolicies}

-- 1. Essential Functions & Access Controls
${funcsAndGrants}

-- 2. Grants for service_role and authenticated
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- 3. Remaining 23 Categories (TLR, RP, GO)
${catLines}
`;

fs.writeFileSync(path.join(__dirname, '..', 'FINAL_DATABASE_SYNC.sql'), fullSql, 'utf8');
console.log('FINAL_DATABASE_SYNC.sql regenerated cleanly.');
