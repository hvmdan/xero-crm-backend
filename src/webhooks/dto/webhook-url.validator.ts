import { LookupAddress, LookupOptions } from 'dns';
import { lookup } from 'dns/promises';
import { isIP } from 'net';
import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { isPrivateIp } from '@/common/utils/network';

export function localWebhookHostsAllowed(): boolean {
  return process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS === 'true';
}

@ValidatorConstraint({ name: 'publicWebhookUrl', async: true })
export class PublicWebhookUrlConstraint implements ValidatorConstraintInterface {
  async validate(value: unknown): Promise<boolean> {
    if (typeof value !== 'string') return false;
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return false;
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
    if (localWebhookHostsAllowed()) return true;
    if (isIP(url.hostname)) return !isPrivateIp(url.hostname);
    try {
      const addresses = (await lookup(url.hostname, { all: true } as LookupOptions)) as LookupAddress[];
      return addresses.length > 0 && addresses.every((entry) => !isPrivateIp(entry.address));
    } catch {
      return false;
    }
  }

  defaultMessage(_args?: ValidationArguments): string {
    return 'url must be an http(s) URL that does not target private, loopback, link-local or reserved addresses.';
  }
}

export function IsPublicWebhookUrl(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string): void => {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: PublicWebhookUrlConstraint,
    });
  };
}
