import { NextRequest, NextResponse } from "next/server";
export async function GET(req: NextRequest,{params}:{params:Promise<{path:string[]}>}) {
 const {path}=await params;
 const route=path.join("/");
 if (!/^(matches\/(upcoming|finished|[0-9]+)|stats\/(accuracy|sports))$/.test(route))
  return NextResponse.json({detail:"Not found"},{status:404});
 try {
  const base=process.env.BACKEND_URL;
  if(!base) throw new Error("Backend not configured");
  const url=new URL("/api/"+route,base);
  for(const key of ["game","limit"]) {
   const value=req.nextUrl.searchParams.get(key);
   if(value!==null) url.searchParams.set(key,value);
  }
  const result=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(15000)});
  return NextResponse.json(await result.json(),{status:result.status});
 } catch {
  return NextResponse.json({detail:"Research service unavailable"},{status:503});
 }
}
