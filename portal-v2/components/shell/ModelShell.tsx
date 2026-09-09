// Presentation only. Authentication and computation remain in each server page.
export function ModelShellView({title,currency,version,hideTitle=false,freshData=null,historyRail=null,children}:{
  title:string;currency:string;tier?:string;version?:string;hideTitle?:boolean;
  freshData?:React.ReactNode;historyRail?:React.ReactNode;children:React.ReactNode;
}) {
  return <main className="mx-auto" style={{maxWidth:1320,padding:'24px 24px 56px'}}>
    {!hideTitle&&<header className="workspace-tool-heading"><h1 className="text-[26px] font-medium">{title}</h1><small>{currency}{version?` · 计算版本 ${version}`:''}</small>{freshData}</header>}
    {hideTitle&&freshData}
    {historyRail}
    <div className={hideTitle?'':'mt-6'}>{children}</div>
  </main>;
}
export function ModelShell(props:Parameters<typeof ModelShellView>[0]) {return <ModelShellView {...props}/>;}
