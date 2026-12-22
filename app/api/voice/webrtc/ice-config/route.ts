import { NextResponse } from "next/server";

interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_ICE_SERVERS: IceServerConfig[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  {
    urls: "turn:openrelay.metered.ca:80",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
  {
    urls: "turn:openrelay.metered.ca:443",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
  {
    urls: "turn:openrelay.metered.ca:443?transport=tcp",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
];

/**
 * Returns WebRTC ICE/TURN server configuration.
 * Priority:
 *  1. Metered.ca API (METERED_DOMAIN + METERED_SECRET_KEY) for ephemeral TURN creds
 *  2. Custom TURN server (TURN_SERVER_URL + TURN_USERNAME + TURN_CREDENTIAL)
 *  3. Public STUN + OpenRelay fallback for local dev/testing
 */
export async function GET() {
  const meteredDomain = process.env.METERED_DOMAIN?.trim();
  const meteredKey = process.env.METERED_SECRET_KEY?.trim();

  if (meteredDomain && meteredKey) {
    try {
      const res = await fetch(
        `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const servers = (await res.json()) as IceServerConfig[];
        if (Array.isArray(servers) && servers.length > 0) {
          return NextResponse.json({
            iceServers: servers,
            source: "metered",
          });
        }
      }
    } catch {
      // Fall through to custom TURN or default fallback
    }
  }

  const customTurnUrl = process.env.TURN_SERVER_URL?.trim();
  const customTurnUser = process.env.TURN_USERNAME?.trim();
  const customTurnCred = process.env.TURN_CREDENTIAL?.trim();

  if (customTurnUrl && customTurnUser && customTurnCred) {
    return NextResponse.json({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        {
          urls: customTurnUrl.split(",").map((u) => u.trim()).filter(Boolean),
          username: customTurnUser,
          credential: customTurnCred,
        },
      ],
      source: "custom_turn",
    });
  }

  return NextResponse.json({
    iceServers: DEFAULT_ICE_SERVERS,
    source: "fallback_public",
  });
}
