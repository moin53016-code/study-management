"use client";

import * as React from "react";
import Link from "next/link";

import {
  ArrowRight,
  CalendarDays,
  CalendarOff,
  ChartNoAxesCombined,
  CheckCheck,
  Clock,
  MapPin,
} from "lucide-react";

import { useAppData } from "@/components/providers/AppDataProvider";

import {
  Alert,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  LifecycleBadge,
} from "@/components/ui/primitives";

import {
  AttendanceAnalytics,
  SemesterDataNotice,
  SubjectHealthCard,
  WeeklyAttendanceCard,
  useAnalyticsClock,
} from "@/components/domain/AttendanceAnalytics";

import {
  computeAttendanceSummary,
  getOccurrenceLifecycle,
} from "@/features/attendance/calculations";

import {
  buildFutureLectures,
  getWeeklyAttendance,
  getAttendanceProgress,
} from "@/features/attendance/analytics";

import {
  isDateExcludedByOffOrHoliday,
} from "@/features/timetable/schedule-engine";

import {
  formatReadableDate,
  formatTimeDisplay,
  getTodayDateString,
} from "@/lib/dates/timezone";

export default function TodayPage() {
  const {
    profile,
    activeSemester,
    selectedSemester,
    semesterDataReady,
    timetableVersions,
    weeklySlots,
    holidays,
    occurrences,
    attendanceRecords,
    syncState,
    accountFetch,
    isOnline,
  } = useAppData();

  const [pendingOfficial,setPendingOfficial]=React.useState(false);
  React.useEffect(()=>{
    if(activeSemester||!isOnline)return;
    let alive=true;
    accountFetch("/api/semesters",{cache:"no-store"}).then(async r=>{if(r.ok){const d=await r.json();if(alive)setPendingOfficial(!!d.pending);}}).catch(()=>{});
    return()=>{alive=false;};
  },[activeSemester,isOnline,accountFetch]);
  const now = useAnalyticsClock();

  const activeId = activeSemester?.id;

  const timezone =
    activeSemester?.timezone ??
    profile?.timezone ??
    "UTC";

  const today = getTodayDateString(
    timezone,
    now
  );

  const timeFmt =
    profile?.timeFormat ?? "12h";

  const eligible = React.useMemo(
    () =>
      occurrences.filter(
        (o) =>
          o.semesterId === activeId &&
          !o.deletedAt
      ),
    [occurrences, activeId]
  );

  const records = React.useMemo(
    () =>
      attendanceRecords.filter(
        (r) => r.semesterId === activeId
      ),
    [attendanceRecords, activeId]
  );

  const marks = React.useMemo(
    () =>
      new Map(
        records.map((r) => [
          r.occurrenceId,
          r.status,
        ])
      ),
    [records]
  );

  const summary = React.useMemo(
    () =>
      activeSemester
        ? computeAttendanceSummary(
            eligible,
            records,
            activeSemester.targetPercent,
            now
          )
        : null,
    [
      activeSemester,
      eligible,
      records,
      now,
    ]
  );

  const progressPoints = React.useMemo(() => getAttendanceProgress(eligible, records, now), [eligible, records, now]);

  const weekly = React.useMemo(
    () =>
      getWeeklyAttendance(
        eligible,
        records,
        timezone,
        now
      ),
    [
      eligible,
      records,
      timezone,
      now,
    ]
  );

  const future = React.useMemo(
    () =>
      activeSemester && semesterDataReady
        ? buildFutureLectures({
            semester: activeSemester,
            versions: timetableVersions,
            slots: weeklySlots,
            holidays,
            occurrences: eligible,
            attendanceRecords: records,
            now,
          })
        : [],
    [
      activeSemester,
      semesterDataReady,
      timetableVersions,
      weeklySlots,
      holidays,
      eligible,
      records,
      now,
    ]
  );

  const dayOccurrences = React.useMemo(
    () =>
      eligible
        .filter(
          (o) => o.classDate === today
        )
        .sort((a, b) =>
          a.startTime.localeCompare(
            b.startTime
          )
        ),
    [eligible, today]
  );

  const next = dayOccurrences
    .filter(
      (o) =>
        o.status === "scheduled" &&
        new Date(o.endsAtUtc).getTime() >
          now.getTime()
    )
    .sort((a, b) =>
      a.startsAtUtc.localeCompare(
        b.startsAtUtc
      )
    )[0];

  const dayExclusion = activeSemester
    ? isDateExcludedByOffOrHoliday(
        today,
        activeSemester.weeklyOffDays,
        holidays
      )
    : {
        excluded: false,
        reason: null,
      };

  const dailyEligible =
    dayOccurrences.filter(
      (o) => o.status === "scheduled"
    );

  const total = dailyEligible.length;

  const marked = dailyEligible.filter(
    (o) =>
      marks.get(o.id) === "present" ||
      marks.get(o.id) === "absent"
  ).length;

  const completed =
    total > 0 && marked === total;

  const progress = total
    ? Math.round((100 * marked) / total)
    : 0;

  if (!activeSemester || !summary) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight">
          Today
        </h1>

        <Card>
          <CardContent className="space-y-3 py-10 text-center">
            <CalendarDays className="mx-auto h-10 w-10 text-indigo-600" />

            <h2 className="text-lg font-semibold">
              {pendingOfficial?"Waiting for official timetable":"No active semester"}
            </h2>

            <p className="text-sm text-slate-500">
              {pendingOfficial?"Your academic details are saved. Your semester and timetable will appear automatically after the administrator publishes a matching schedule.":"Start a semester to track classes and attendance."}
            </p>

            <Link
              href="/semesters"
              className="inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              {pendingOfficial?"Update academic details":"Start New Semester"}
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (
    selectedSemester?.id !== activeId ||
    !semesterDataReady
  ) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">
          Today
        </h1>

        <SemesterDataNotice />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <AcademicDetailsNotice key={activeId} semesterId={activeId!} />
      <OfficialReviewNotice key={activeId} />

      {/* Dashboard Header */}

      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
          {activeSemester.name}
        </p>

        <h1 className="text-2xl font-semibold tracking-tight">
          Today · {formatReadableDate(today)}
        </h1>
      </div>

      {syncState === "offline" && (
        <Alert variant="warning">
          You are offline. Showing locally
          available academic records.
        </Alert>
      )}

      {/* Top Summary Cards */}

      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">

        {/* Overall Attendance */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium uppercase tracking-wider">
              Overall Attendance
            </CardTitle>
          </CardHeader>

          <CardContent>
            <p className="text-2xl font-bold tabular-nums">
              {summary.projection.percentage ===
              null
                ? "—"
                : `${summary.projection.percentage}%`}
            </p>

            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {summary.present} /{" "}
              {summary.totalMarked} Classes
            </p>

            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Targeted{" "}
              {activeSemester.targetPercent}%
            </p>

            {!summary.totalMarked && (
              <p className="mt-1 text-[11px] text-slate-500">
                No attendance recorded
              </p>
            )}
          </CardContent>
        </Card>

        {/* Weekly Attendance */}

        <WeeklyAttendanceCard
          percentage={weekly.percentage}
          days={weekly.days}
          present={weekly.present}
          total={weekly.total}
        />

        {/* Next Class Today */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium uppercase tracking-wider">
              Next Class Today
            </CardTitle>
          </CardHeader>

          <CardContent>
            {next ? (
              <>
                <p className="break-words text-base font-semibold">
                  {next.subjectNameSnapshot}
                </p>

                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5 shrink-0" />

                  {formatTimeDisplay(
                    next.startTime,
                    timeFmt
                  )}

                  {next.room
                    ? ` · ${next.room}`
                    : ""}
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold">
                  No upcoming classes
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  Rest of today is clear
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Today's Progress */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium uppercase tracking-wider">
              Today&apos;s Progress
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-2">

              <div className="flex items-baseline gap-1.5">
                <span
                  className={`text-2xl font-bold tabular-nums ${
                    completed
                      ? "text-emerald-600 dark:text-emerald-400"
                      : total === 0
                      ? "text-slate-400"
                      : "text-indigo-600 dark:text-indigo-400"
                  }`}
                >
                  {marked}
                </span>

                <span className="text-base font-medium text-slate-400">
                  / {total}
                </span>
              </div>

              {completed ? (
                <CheckCheck className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
              ) : total === 0 ? (
                <CalendarOff className="h-6 w-6 text-slate-400" />
              ) : (
                <ChartNoAxesCombined className="h-6 w-6 text-indigo-500 dark:text-indigo-400" />
              )}
            </div>

            <div
              role="progressbar"
              aria-label="Today's attendance marking progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              aria-valuetext={`${marked} of ${total} classes marked`}
              className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
            >
              <div
                className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${
                  completed
                    ? "bg-emerald-500"
                    : "bg-indigo-500 dark:bg-indigo-400"
                }`}
                style={{
                  width: `${progress}%`,
                }}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Attendance Analytics */}

      <AttendanceAnalytics
        summary={summary}
        target={activeSemester.targetPercent}
        futureLectures={future}
        progressPoints={progressPoints}
      />

      {/* Schedule and Subject Health */}

      <div className="grid gap-5 lg:grid-cols-3">

        {/* Today's Schedule */}

        <Card className="min-w-0 lg:col-span-2">
          <CardHeader className="flex flex-col gap-2 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">

            <div>
              <CardTitle>
                Today&apos;s Schedule
              </CardTitle>

              <p className="mt-0.5 text-xs text-slate-500">
                {formatReadableDate(today)}
              </p>
            </div>

            <Link
              href="/schedule"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Manage Schedule

              <ArrowRight className="h-3.5 w-3.5" />
            </Link>

          </CardHeader>

          <CardContent className="space-y-3 pt-4">

            {!dayOccurrences.length ? (
              <div className="space-y-2 py-7 text-center">

                {dayExclusion.excluded ? (
                  <>
                    <CalendarOff className="mx-auto h-9 w-9 text-slate-400" />

                    <p className="text-sm font-medium">
                      {dayExclusion.reason ===
                      "weekly_off"
                        ? "Weekly Off Day"
                        : "Confirmed Holiday"}
                    </p>
                  </>
                ) : !weeklySlots.length ? (
                  <>
                    <CalendarDays className="mx-auto h-9 w-9 text-slate-400" />

                    <p className="text-sm font-medium">
                      No timetable yet
                    </p>

                    <Link
                      href="/timetable"
                      className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Set Up Timetable
                    </Link>
                  </>
                ) : (
                  <>
                    <Clock className="mx-auto h-9 w-9 text-slate-400" />

                    <p className="text-sm font-medium">
                      No classes scheduled today
                    </p>
                  </>
                )}

              </div>
            ) : (
              dayOccurrences.map((occ) => {
                const lifecycle =
                  getOccurrenceLifecycle(
                    occ,
                    marks.get(occ.id) ??
                      "unmarked",
                    now
                  );

                return (
                  <div
                    key={occ.id}
                    className="flex items-center gap-2 sm:gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                  >

                    <div
                      className="mt-1 h-9 w-1.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor:
                          occ.color ||
                          "#4f46e5",
                      }}
                    />

                    <div className="min-w-0 flex-1 space-y-1">

                      <div className="flex flex-wrap items-center gap-2">

                        <p className="break-words text-sm font-semibold">
                          {occ.subjectNameSnapshot}
                        </p>


                        {occ.isExtra && (
                          <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            Extra Class
                          </span>
                        )}

                        {occ.classType ===
                          "practical" && (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            Practical
                          </span>
                        )}

                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">

                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />

                          {formatTimeDisplay(
                            occ.startTime,
                            timeFmt
                          )}

                          {" – "}

                          {formatTimeDisplay(
                            occ.endTime,
                            timeFmt
                          )}
                        </span>

                        {occ.room && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />

                            {occ.room}
                          </span>
                        )}

                      </div>

                      {occ.status ===
                        "cancelled" &&
                        occ.cancelReason && (
                          <p className="text-[11px] text-slate-500">
                            Reason:{" "}
                            {occ.cancelReason}
                          </p>
                        )}

                    </div>
                    <div className="ml-auto shrink-0 self-center whitespace-nowrap"><LifecycleBadge lifecycle={lifecycle} /></div>
                  </div>
                );
              })
            )}

          </CardContent>
        </Card>

        {/* Subject Health */}

        <div className="min-w-0">
          <SubjectHealthCard
            subjects={summary.subjects}
            target={
              activeSemester.targetPercent
            }
          />
        </div>

      </div>
    </div>
  );
}
function AcademicDetailsNotice({semesterId}:{semesterId:string}){
 const {accountFetch,isOnline}=useAppData();
 const [needed,N]=React.useState(false),[department,D]=React.useState(""),[course,C]=React.useState(""),[semester,S]=React.useState(""),[batch,B]=React.useState(""),[busy,U]=React.useState(false),[error,E]=React.useState("");
 React.useEffect(()=>{if(!isOnline)return;const controller=new AbortController();accountFetch("/api/semesters/academic",{cache:"no-store",signal:controller.signal}).then(async r=>{if(r.ok){const d=await r.json();if(!controller.signal.aborted)N(d.needsAcademicDetails===true);}}).catch(()=>{});return()=>controller.abort();},[semesterId,isOnline,accountFetch]);
 if(!needed||!isOnline)return null;
 async function submit(e:React.FormEvent){e.preventDefault();if(busy||!isOnline)return;U(true);E("");try{const r=await accountFetch("/api/semesters/academic",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({department,course,semester:Number(semester),batch})});const d=await r.json();if(!r.ok)throw new Error(d.error??"Unable to save details");N(false);}catch(e){E(e instanceof Error?e.message:"Unable to save details");}finally{U(false);}}
 return <Card><CardContent className="space-y-3 p-4"><h2 className="font-semibold">Confirm your academic details</h2><p className="text-sm text-slate-500">Your current semester, timetable and attendance will remain unchanged. Official timetable linking requires a separate safe reconciliation.</p><form className="space-y-3" onSubmit={submit}><div className="grid grid-cols-2 gap-3"><label className="text-sm">Department<input required maxLength={24} className="block w-full rounded border bg-transparent p-2" placeholder="IT" value={department} onChange={e=>D(e.target.value.toUpperCase())}/></label><label className="text-sm">Course<input required maxLength={24} className="block w-full rounded border bg-transparent p-2" placeholder="BCA" value={course} onChange={e=>C(e.target.value.toUpperCase())}/></label><label className="text-sm">Semester<select required className="block w-full rounded border bg-transparent p-2" value={semester} onChange={e=>S(e.target.value)}><option value="">Select</option>{Array.from({length:8},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label><label className="text-sm">Batch<select required className="block w-full rounded border bg-transparent p-2" value={batch} onChange={e=>B(e.target.value)}><option value="">Select</option><option>A</option><option>B</option></select></label></div>{error&&<p role="alert" className="text-sm text-red-600">{error}</p>}<button disabled={busy||!isOnline} className="rounded bg-indigo-600 px-4 py-2 text-sm text-white" type="submit">{busy?"Saving…":"Save academic details"}</button></form></CardContent></Card>;
}

function OfficialReviewNotice(){
 const {accountFetch,isOnline,pendingCount,syncNow,officialSyncStatus,officialUpdateSequence,retryOfficialSync}=useAppData();
 type Review={status:string;reviewToken?:string;blocked?:boolean;mergeAvailable?:boolean;conflictDays?:number[];effectiveFrom?:string;unchanged?:number;personalOnly?:{subjectName:string;dayOfWeek:number;startTime:string;endTime:string}[];officialOnly?:{subjectName:string;dayOfWeek:number;startTime:string;endTime:string}[]};
 const [review,setReview]=React.useState<Review|null>(null),[busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 const [confirmed,setConfirmed]=React.useState(false);
 const [dismissedUpdate,setDismissedUpdate]=React.useState(0);
 const showUpdate=officialSyncStatus==="updated"&&officialUpdateSequence>dismissedUpdate;
 // Keep normal checks silent, but retain the review path for protected personal data.
 if(!showUpdate&&officialSyncStatus!=="conflict"&&!review&&!busy&&!error)return null;
 if(showUpdate&&!review&&!busy&&!error)return <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"><span>Official timetable updated automatically.</span><button type="button" aria-label="Dismiss timetable update" className="rounded px-2 py-1 font-medium" onClick={()=>setDismissedUpdate(officialUpdateSequence)}>Dismiss</button></div>;

 async function apply(choice:"official"|"merge"){
  if(busy||!isOnline||pendingCount||!confirmed||!review?.reviewToken||review.blocked)return;
  setBusy(true);setError("");
  try{
   const r=await accountFetch("/api/semesters/official-preview",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({choice,reviewToken:review.reviewToken})});
   if(!r.ok){setReview(null);throw new Error("Unable to apply update. Check the timetable again.");}
   setReview({status:"linked"});setConfirmed(false);
   await syncNow({fresh:true});
  }catch{setError("Unable to finish the update or refresh. Check the timetable again.");}finally{setBusy(false);}
 }
 async function check(){
  if(busy||!isOnline)return;
  setBusy(true);setError("");setReview(null);setConfirmed(false);
  try{const r=await accountFetch("/api/semesters/official-preview",{cache:"no-store"});if(!r.ok)throw new Error("Unable to check official timetable. Try again.");setReview(await r.json());}
  catch{setError("Unable to check official timetable. Try again.");}finally{setBusy(false);}
 }
 return <Card><CardContent className="space-y-3 p-4"><h2 className="font-semibold">Official timetable</h2><p role="status" className="text-sm">{({checking:"Checking for updates…",updated:"Official update applied",up_to_date:"Official version up to date",waiting:"Waiting for matching timetable or pending changes",conflict:"Review required before applying changes",failed:"Official sync failed. Automatic retry scheduled.",offline:"Offline — existing timetable retained"} as Record<string,string>)[officialSyncStatus]}</p>{officialSyncStatus==="failed"&&<button type="button" className="rounded border px-3 py-2 text-sm" onClick={retryOfficialSync}>Retry sync</button>}<button type="button" disabled={busy||!isOnline} onClick={check} className="rounded border px-3 py-2 text-sm">{busy?"Checking…":"Check official timetable"}</button>{error&&<p role="alert" className="text-sm text-red-600">{error}</p>}{review&&review.status!=="review"&&<p className="text-sm">{review.status==="linked"?"Official timetable version is linked.":review.status==="waiting"?"No matching timetable for this semester cycle yet.":review.status==="academic_details_required"?"Confirm academic details first.":"No active semester."}</p>}{review?.status==="review"&&<div className="space-y-2 text-sm"><p>Proposed effective date: {review.effectiveFrom}. {review.unchanged} matching classes.</p>{([["Your schedule only",review.personalOnly],["Official schedule only",review.officialOnly]] as const).map(([label,slots])=><div key={label}><h3 className="font-medium">{label}</h3>{slots?.length?slots.map((s,i)=><p key={i}>{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][s.dayOfWeek]} · {s.startTime}–{s.endTime} · {s.subjectName}</p>):<p>None</p>}</div>)}<p className="text-slate-500">Applying replaces future regular classes from the displayed date. Past attendance is not changed.</p>{review.blocked?<p role="alert">Future versions, marked attendance or extra classes require manual review.</p>:<><label className="flex gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I reviewed the differences and confirm my selected update.</label><button type="button" disabled={busy||!confirmed||!isOnline||pendingCount>0} onClick={()=>void apply("official")} className="rounded border px-3 py-2">Use official timetable</button>{review.mergeAvailable&&<button type="button" disabled={busy||!confirmed||!isOnline||pendingCount>0} onClick={()=>void apply("merge")} className="rounded border px-3 py-2">Merge safe changes</button>}{!!review.conflictDays?.length&&<p>Both schedules changed on: {review.conflictDays.map(d=>["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][d]).join(", ")}. Automatic merge is blocked.</p>}</>}{pendingCount>0&&<p>Sync pending local changes before applying.</p>}<button type="button" disabled={busy} onClick={()=>{setReview(null);setConfirmed(false)}} className="rounded border px-3 py-2">Keep my timetable for now</button></div>}</CardContent></Card>;
}
