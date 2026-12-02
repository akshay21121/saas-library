import type { NextFunction, Request, Response } from 'express';
import { classifyHost, type HostClassification } from '@librarypilot/shared';

declare global {
  namespace Express {
    interface Request {
      hostContext?: HostClassification;
    }
  }
}

/**
 * Resolves the incoming request hostname into SaaS main, tenant subdomain,
 * custom domain, or local dev context without trusting client body/query inputs.
 */
export function createHostResolverMiddleware(mainDomain: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const trustProxy = req.app.get('trust proxy');
    const isProxyTrusted = typeof trustProxy === 'number' ? trustProxy > 0 : Boolean(trustProxy);
    const forwardedHost = isProxyTrusted ? req.header('x-forwarded-host') : undefined;
    const rawHost = forwardedHost ?? req.header('host') ?? '';
    req.hostContext = classifyHost(rawHost, mainDomain);
    next();
  };
}
