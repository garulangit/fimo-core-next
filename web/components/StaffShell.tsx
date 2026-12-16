import {withRequestFeedback} from '@/lib/page-feedback';
import AgentFab from "./AgentFab";
import {roleLabel} from '@/lib/roles';
import {Suspense} from "react";
import Splash from "./Splash";
import NavProgress from "./NavProgress";
import { staffContext } from '@/lib/bus';
import Link from 'next/link';
import { LogoFull, LogoIcon } from '@/components/Logo';
import MobileNav from '@/components/MobileNav';
import ThemeToggle from '@/components/ThemeToggle';
import GlobalSearch from '@/components/GlobalSearch';
import AccountMenu from '@/components/AccountMenu';
import AppFooter from '@/components/AppFooter';
import ToastStack from '@/components/ToastStack';
import NavLinks from '@/components/NavLinks';
import BottomNav from '@/components/BottomNav';
import NotificationCenter from '@/components/NotificationCenter';

async function StaffShell({children}:{children:React.ReactNode}) {
  const staff=await staffContext();
  const has=(code:string)=>staff.permissions.includes(code);
  const featureAccess={
    'branding.overview':has('branding.dashboard.view'), 'branding.buses':has('branding.bus.view'),
    'branding.bookings':has('branding.booking.view'), 'branding.history':has('branding.booking.view'),
    'branding.documents':has('branding.documents.view'), 'branding.reports':has('branding.reports.view')
  };
  const brandingVisible=Object.values(featureAccess).some(Boolean);
  const claimAccess={'claim.overview':has('claim.dashboard.view'),'claim.list':has('claim.claim.view'),'claim.verify':has('claim.claim.verify'),'claim.reports':has('claim.reports.view'),'claim.create':has('claim.claim.create')&&has('claim.claim.view')};
  const navigation={modules:[{code:'operasional',name:'Ringkasan Operasional',enabled:true},{code:'agent',name:'Agent',enabled:true},{code:'photo_stamp',name:'Photo Stamp',enabled:true},{code:'claim',name:'Klaim Subsidi',enabled:true},{code:'branding',name:'Branding TransJogja',enabled:true},{code:'spm',name:'Denda SPM',enabled:true}],
    moduleAccess:{operasional:{read:has('operasional.view'),write:has('operasional.refresh')},workspace:{read:has('workspace.applications')||has('workspace.drive'),write:false},agent:{read:has('agent.use'),write:false},photo_stamp:{read:has('photo_stamp.view'),write:false},claim:{read:Object.values(claimAccess).some(Boolean),write:has('claim.claim.edit')},branding:{read:brandingVisible,write:has('branding.booking.manage')},spm:{read:has('spm.view'),write:has('spm.manage')}},featureAccess:{...featureAccess,'operasional.view':has('operasional.view'),...claimAccess,'platform.home':has('platform.home.view'),'platform.dashboard':has('platform.dashboard.view'),'workspace.applications':has('workspace.applications'),'workspace.drive':has('workspace.drive')}};
  return <>
    <Splash/><Suspense fallback={null}><NavProgress/></Suspense>
    <a className="skip-main" href="#main-content">Lewati navigasi</a>
    <div className="aurora-mist" aria-hidden="true" /><div className="shell">
      <div className="main-col">
      <aside className="sidebar" id="staff-sidebar" aria-label="Menu staf"><div className="brand brand-logo"><div style={{width:148}}><LogoFull/></div>
        <div className="oms" style={{fontSize:15,marginTop:2}}>FIMO<span className="grad-text">.</span></div></div>
        <NavLinks {...navigation} permissions={staff.permissions}/>
      </aside>
      <header className="app-header"><MobileNav/>
        <Link className="fleet-brand" href={has('platform.home.view')?'/home':has('platform.dashboard.view')?'/':'#main-content'}>
          <span><LogoIcon/></span>FIMO
        </Link>
        <div className="app-header-actions">{(has('platform.search.view')||has('branding.bus.view')) && <GlobalSearch global={has('platform.search.view')}/>}<ThemeToggle/>{has("platform.notifications.view")&&<NotificationCenter canCreateLetter={staff.permissions.includes("branding.documents.manage")}/>}
          <AccountMenu displayName={staff.display_name} username={staff.username} roles={[roleLabel(staff.role)]}/>
        </div></header>
        <main id="main-content" tabIndex={-1} className="main page-enter">
          {children}<AppFooter/>
        </main>
      </div>
    </div><ToastStack/><AgentFab show={has("agent.use")}/><BottomNav {...navigation}/>
  </>;
}

export default withRequestFeedback(StaffShell);
