import argon2 from "argon2";
import { env } from "../../config/env.js";

export interface PasswordServiceOptions {
  memoryCost?: number;
  timeCost?: number;
}

export class PasswordService {
  private readonly memoryCost: number;
  private readonly timeCost: number;

  constructor(options: PasswordServiceOptions = {}) {
    this.memoryCost = options.memoryCost ?? env.auth.argon2MemoryCost;
    this.timeCost = options.timeCost ?? env.auth.argon2TimeCost;
  }

  public async hash(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: this.memoryCost,
      timeCost: this.timeCost,
    });
  }

  public async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }
}
