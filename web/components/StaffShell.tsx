import {withRequestFeedback} from '@/lib/page-feedback';
import AgentFab from "./AgentFab";
import {roleLabel} from '@/lib/roles';
import {Suspense} from "react";
import Splash from "./Splash";
import NavProgress from "./NavProgress";
import { AppearanceProvider } from './Appearance';
import { apiRequest, staffContext } from '@/lib/bus';
import Link from 'next/link';
import { LogoFull, LogoIcon } from '@/components/Logo';
import MobileNav from '@/components/MobileNav';
import ThemeToggle from '@/components/ThemeToggle';
import GlobalSearch from '@/components/GlobalSearch';
import AccountMenu from '@/components/AccountMenu';
import AppFooter from '@/components/AppFooter';
import ToastStack from '@/components/ToastStack';
import { cookies } from 'next/headers';
import StaffSidebar from './StaffSidebar';
import NavLinks from '@/components/NavLinks';
import BottomNav from '@/components/BottomNav';
import NotificationCenter from '@/components/NotificationCenter';

async function StaffShell({children}:{children:React.ReactNode}) {
  const [staff, appearance] = await Promise.all([
    staffContext(), apiRequest('/preferences/appearance').then(response => response.json()),
  ]);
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
  return <AppearanceProvider key={staff.id} initial={appearance}>
    <Splash/><Suspense fallback={null}><NavProgress/></Suspense>
    <a className="skip-main" href="#main-content">Lewati navigasi</a>
    <div className="shell">
      <StaffSidebar initialCompact={(await cookies()).get("fimo-nav-compact")?.value === "1"}
        brand={<><strong>FIMO<span className="grad-text">.</span></strong><LogoFull/></>}>
        <NavLinks {...navigation} permissions={staff.permissions}/>
      </StaffSidebar>
      <div className="main-col">
      <header className="app-header"><MobileNav/>
        <div className="app-header-title">Fleet Integrated Management &amp; Operations<span>Trans Jogja</span></div>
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
  </AppearanceProvider>;
}

export default withRequestFeedback(StaffShell);
