import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { AuthorizationError, requireWorkspaceRole } from "../_shared/authorization.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface SchedulePostRequest {
  post_id: string;
  scheduled_for: string; // ISO 8601
  scheduled_timezone?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Build a client scoped to the calling user
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body: SchedulePostRequest = await req.json();
    const { post_id, scheduled_timezone } = body;
    let { scheduled_for } = body;

    if (!post_id || !scheduled_for) {
      return new Response(
        JSON.stringify({ error: "post_id and scheduled_for are required" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Validate scheduled_for is in the future
    const scheduledDate = new Date(scheduled_for);
    if (!/(Z|[+-]\d{2}:\d{2})$/i.test(scheduled_for) || !Number.isFinite(scheduledDate.getTime()) || scheduledDate <= new Date()) {
      return new Response(
        JSON.stringify({ error: "scheduled_for must be in the future" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }
    scheduled_for = scheduledDate.toISOString();
    if (scheduled_timezone !== undefined) {
      try {
        if (typeof scheduled_timezone !== "string" || !scheduled_timezone) throw new Error("Invalid timezone");
        new Intl.DateTimeFormat("en-US", { timeZone: scheduled_timezone }).format();
      } catch {
        return new Response(JSON.stringify({ error: "scheduled_timezone must be a valid IANA timezone" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Fetch post via user-scoped client (RLS enforces workspace membership)
    const { data: post, error: postError } = await supabase
      .from("posts")
      .select("id, workspace_id, status, social_account_id, platform")
      .eq("id", post_id)
      .single();

    if (postError || !post) {
      return new Response(
        JSON.stringify({ error: "Post not found or access denied" }),
        {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Get caller's user id
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    await requireWorkspaceRole(
      serviceClient,
      post.workspace_id,
      user.id,
      ["owner", "admin", "editor"],
    );

    if (!post.social_account_id) {
      return new Response(
        JSON.stringify({ error: "Select a social account before scheduling this post" }),
        {
          status: 422,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const { data: socialAccount, error: socialAccountError } = await serviceClient
      .from("social_accounts")
      .select("id, workspace_id, platform, status")
      .eq("id", post.social_account_id)
      .single();

    if (socialAccountError || !socialAccount) {
      return new Response(
        JSON.stringify({ error: "Selected social account was not found" }),
        {
          status: 422,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (socialAccount.workspace_id !== post.workspace_id || socialAccount.platform !== post.platform) {
      return new Response(
        JSON.stringify({ error: "Selected social account does not match this post's workspace or platform" }),
        {
          status: 422,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (socialAccount.status !== "active") {
      return new Response(
        JSON.stringify({ error: "Selected social account is no longer active" }),
        {
          status: 422,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Update post status + scheduled_for
    const { error: updateError } = await serviceClient
      .from("posts")
      .update({ status: "scheduled", scheduled_for, scheduled_timezone: scheduled_timezone ?? null })
      .eq("id", post_id);

    if (updateError) throw updateError;

    // Upsert by post_id so rescheduling failed posts refreshes the existing job
    // instead of leaving stale run_at values behind.
    const { data: job, error: jobError } = await serviceClient
      .from("publish_jobs")
      .upsert(
        {
          post_id,
          run_at: scheduled_for,
          status: "queued",
          attempt_count: 0,
          last_error: null,
        },
        { onConflict: "post_id" },
      )
      .select()
      .single();

    if (jobError) throw jobError;

    // Audit log
    await serviceClient.from("audit_logs").insert({
      workspace_id: post.workspace_id,
      action: "post.scheduled",
      entity_type: "post",
      entity_id: post_id,
      actor_user_id: user.id,
      metadata: { scheduled_for, publish_job_id: job.id },
    });

    // Fire Inngest event so the publish-scheduled-post function can sleep
    // until the scheduled time and then trigger the queue processor.
    // Non-blocking: a delivery failure does not fail the schedule operation.
    const inngestEventKey = Deno.env.get("INNGEST_API_KEY") ?? Deno.env.get("INNGEST_EVENT_KEY");
    if (inngestEventKey) {
      try {
        const inngestRes = await fetch(`https://inn.gs/e/${inngestEventKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "post/scheduled",
            data: {
              post_id,
              scheduled_for,
              platform: post.platform,
            },
          }),
        });
        if (!inngestRes.ok) {
          const body = await inngestRes.text();
          console.error(`Inngest event rejected (${inngestRes.status}): ${body}`);
        }
      } catch (inngestErr) {
        console.error("Inngest event delivery failed (non-fatal):", inngestErr);
      }
    } else {
      console.warn("No INNGEST_API_KEY secret set — post/scheduled event not sent");
    }

    return new Response(
      JSON.stringify({ success: true, publish_job_id: job.id }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return new Response(JSON.stringify({ error: message }), {
      status: err instanceof AuthorizationError ? 403 : 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
