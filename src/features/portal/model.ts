import source from './catalog.json';
import { z } from 'zod';

export const roles = ['developer','super_admin','dean','department_admin','coordinator'] as const;
export type Role = typeof roles[number];
export const roleNames: Record<Role,string> = {developer:'Developer',super_admin:'Super Admin',dean:'Dean',department_admin:'Department Admin',coordinator:'NIRF Coordinator'};
export const rolePaths: Record<Role,string> = {developer:'/developer',super_admin:'/super-admin',dean:'/dean',department_admin:'/department-admin',coordinator:'/coordinator'};
export const roleDescriptions: Record<Role,string> = {
  developer:'Configure the platform, source definitions and system settings.',
  super_admin:'Manage the institution and explore every department’s contribution.',
  dean:'Explore institution-wide analytics, records and reports.',
  department_admin:'Manage your department’s records, people and data coverage.',
  coordinator:'Bring your assigned categories to life with accurate, current data.',
};
export type Field = {key:string;label:string;type:string;options:string[];computed:boolean;department:boolean};
export type Category = {
  id:string;
  module:string;
  name:string;
  description:string;
  view:string;
  scope:string;
  dimension:string;
  formulaCount:number;
  fields:Field[];
  capacity:number;
  headerRow?:number;
  isCustom?:boolean;
};
export type PortalModule = {
  code:string;
  name:string;
  description:string;
  weight:number;
  filename:string;
  sha256?:string;
  count:number;
  storageBucket?:string;
  storagePath?:string;
  uploadedAt?:string;
  uploadedBy?:string;
  isCustom?:boolean;
};
export const modules: PortalModule[] = source.modules;
export const categories: Category[] = source.categories;
export type Membership = {user_id:string;full_name:string;role:Role;department_id:string|null;is_active:boolean};
export type RecordData = {id:string;category_id:string;cycle_id:string;department_id:string|null;values:Record<string,string|number>;revision:number;updated_at:string;source_row:number|null};
export function categoryById(id:string) {return categories.find(c=>c.id===id);}
export function canWrite(role?:Role) {return role==='super_admin'||role==='department_admin'||role==='coordinator';}
export function recordSchema(category:Category) {
  const fields:Record<string,z.ZodTypeAny>={};
  for(const f of category.fields.filter(f=>!f.computed)) {
    fields[f.key] = f.type==='number' ? z.number().finite().min(0).optional() :
      f.options.length ? z.string().refine(v=>v===''||f.options.includes(v),'Choose a source-defined option').optional() :
      f.type==='date' ? z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/,'Use a valid date').optional() : z.string().max(4000).optional();
  }
  return z.object(fields).strict().refine(v=>Object.values(v).some(x=>x!==''&&x!==undefined),'Enter at least one value');
}
