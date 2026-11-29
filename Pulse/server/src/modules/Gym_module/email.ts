import nodemailer from "nodemailer";

type GymInvitationEmail = {
  to: string;
  recipientName: string;
  gymName: string;
  inviteUrl: string;
  expiresAt: Date;
};

type WorkspaceInvitationEmail = GymInvitationEmail & {
  role: "MEMBER" | "TRAINER";
};

export type InvitationDeliveryStatus = "sent" | "not_configured" | "failed";

let smtpFallbackWarningShown = false;

function smtpEnabled() {
  return Boolean(
    process.env.BREVO_SMTP_HOST && process.env.BREVO_SMTP_USER && process.env.BREVO_SMTP_PASSWORD,
  );
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    };
    return entities[character] ?? character;
  });
}

export async function sendGymInvitationEmail(
  input: GymInvitationEmail,
): Promise<InvitationDeliveryStatus> {
  return sendInvitationEmail({ ...input, role: "GYM_ADMIN" });
}

export async function sendWorkspaceInvitationEmail(
  input: WorkspaceInvitationEmail,
): Promise<InvitationDeliveryStatus> {
  return sendInvitationEmail(input);
}

/**
 * Formats invitation delivery metadata, exposing a development setup link only
 * in non-production environments or when EXPOSE_INVITATION_LINK is explicitly enabled.
 */
export function formatInvitationDelivery(
  invitation: { id: string; email: string; expiresAt: Date },
  inviteUrl: string,
  deliveryStatus: InvitationDeliveryStatus,
) {
  const exposeLink =
    process.env.NODE_ENV !== "production" || process.env.EXPOSE_INVITATION_LINK === "true";

  return {
    id: invitation.id,
    email: invitation.email,
    expiresAt: invitation.expiresAt,
    deliveryStatus:
      deliveryStatus === "not_configured" && exposeLink
        ? ("development_link" as const)
        : deliveryStatus,
    ...(exposeLink ? { inviteUrl } : {}),
  };
}

async function sendInvitationEmail(
  input: GymInvitationEmail & { role: "GYM_ADMIN" | "MEMBER" | "TRAINER" },
): Promise<InvitationDeliveryStatus> {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL ?? process.env.PLATFORM_ADMIN_EMAIL;
  const useSmtp = smtpEnabled();
  if (!senderEmail || (!apiKey && !useSmtp)) return "not_configured";

  const gymName = escapeHtml(input.gymName);
  const recipientName = escapeHtml(input.recipientName);
  const inviteUrl = escapeHtml(input.inviteUrl);
  const expiry = input.expiresAt.toLocaleDateString("en-IN", {
    dateStyle: "long",
    timeZone: "Asia/Kolkata",
  });
  const roleLabel =
    input.role === "TRAINER" ? "trainer" : input.role === "MEMBER" ? "member" : "gym administrator";
  const actionLabel =
    input.role === "TRAINER"
      ? "Set up trainer access"
      : input.role === "MEMBER"
        ? "Set up member access"
        : "Set up Super Admin access";
  const subject = `Your ${roleLabel} invitation for ${input.gymName} on PULSE`;
  const textContent = `You have been invited as a ${roleLabel} to ${input.gymName} on PULSE. Set your password here: ${input.inviteUrl}. This link expires on ${expiry}.`;
  const htmlContent = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1b2421"><p>Hello ${recipientName},</p><p>You have been invited as a ${roleLabel} to <strong>${gymName}</strong> on PULSE.</p><p><a href="${inviteUrl}" style="display:inline-block;background:#1e5b3d;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none">${actionLabel}</a></p><p>This one-time link expires on ${expiry}. You will create or confirm your account after opening it.</p><p>If you were not expecting this invitation, you can ignore this email.</p></div>`;

  if (useSmtp) {
    try {
      const port = Number.parseInt(process.env.BREVO_SMTP_PORT ?? "587", 10);
      const secure = process.env.BREVO_SMTP_SECURE === "true" || port === 465;
      const transporter = nodemailer.createTransport({
        host: process.env.BREVO_SMTP_HOST,
        port,
        secure,
        requireTLS: !secure,
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 10_000,
        auth: {
          user: process.env.BREVO_SMTP_USER,
          pass: process.env.BREVO_SMTP_PASSWORD,
        },
      });
      await transporter.sendMail({
        from: `${process.env.BREVO_SENDER_NAME ?? "PULSE"} <${senderEmail}>`,
        to: input.to,
        subject,
        text: textContent,
        html: htmlContent,
      });
      return "sent";
    } catch (error) {
      const smtpError = error as { code?: string; responseCode?: number };
      console.error("Brevo SMTP invitation email failed", {
        code: smtpError.code,
        responseCode: smtpError.responseCode,
      });
      return "failed";
    }
  }

  // Keep the REST API fallback for installations that only have a Brevo API key.
  if (!apiKey) return "not_configured";
  if (process.env.BREVO_SMTP_HOST && !smtpFallbackWarningShown) {
    smtpFallbackWarningShown = true;
    console.warn(
      "Brevo SMTP is not enabled: set BREVO_SMTP_USER and BREVO_SMTP_PASSWORD. Falling back to the Brevo REST API.",
    );
  }
  let response: Response;
  try {
    response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: {
          name: process.env.BREVO_SENDER_NAME ?? "PULSE",
          email: senderEmail,
        },
        to: [{ email: input.to, name: input.recipientName }],
        subject,
        textContent,
        htmlContent,
      }),
    });
  } catch {
    console.error("Brevo invitation email could not be reached");
    return "failed";
  }

  if (!response.ok) {
    let providerCode: string | undefined;
    try {
      const body = (await response.json()) as { code?: string };
      if (typeof body.code === "string" && /^[a-z_]+$/i.test(body.code)) providerCode = body.code;
    } catch {
      // Keep the delivery failure non-sensitive if Brevo does not return JSON.
    }
    console.error("Brevo API invitation email failed", {
      status: response.status,
      code: providerCode,
    });
    return "failed";
  }
  return "sent";
}
