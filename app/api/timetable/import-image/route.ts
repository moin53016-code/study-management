import {NextResponse} from "next/server";
export async function POST(){return NextResponse.json({error:"Image import is now available only in the admin portal.",code:"ADMIN_ONLY"},{status:410,headers:{"Cache-Control":"private, no-store"}});}
