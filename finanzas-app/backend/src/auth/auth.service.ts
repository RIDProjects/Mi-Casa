import { Injectable, Logger, UnauthorizedException, ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from '../database/entities/user.entity';
import { Role } from '../database/entities/role.entity';
import { House } from '../database/entities/house.entity';
import { HouseCurrency } from '../database/entities/house-currency.entity';
import { HouseInvitation } from '../database/entities/house-invitation.entity';
import { CURRENCY_META } from '../house-currencies/house-currencies.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { modulesForCountry } from '../common/editions';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { toSafeUser } from '../users/safe-user';
import { normalizeEmail, emailMatch } from '../common/utils/normalize-email';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(Role) private roleRepo: Repository<Role>,
    @InjectRepository(House) private houseRepo: Repository<House>,
    @InjectRepository(HouseCurrency)
    private houseCurrencyRepo: Repository<HouseCurrency>,
    @InjectRepository(HouseInvitation)
    private invitationRepo: Repository<HouseInvitation>,
    private jwtService: JwtService,
    private notificationsService: NotificationsService,
  ) {}

  async register(dto: RegisterDto) {
    // Check if email already exists
    const email = normalizeEmail(dto.email);
    const existing = await this.userRepo.findOne({ where: { email: emailMatch(email) } });
    if (existing) throw new ConflictException('El email ya está registrado');

    // Hash password
    const hashedPassword = await bcrypt.hash(dto.password, 12);

    let house: House;
    let invitation: HouseInvitation | null = null;
    let isHouseAdmin = false;
    let roleName: string;

    if (dto.invitationToken) {
      // Registro vía invitación: la casa y el rol ya vienen definidos por la invitación,
      // no se pide/valida nombre ni contraseña de casa.
      invitation = await this.invitationRepo.findOne({
        where: { token: dto.invitationToken },
        relations: ['house'],
      });
      if (!invitation || invitation.status !== 'pending') {
        throw new BadRequestException('Invitación inválida o ya utilizada');
      }
      if (new Date() > invitation.expiresAt) {
        throw new BadRequestException('La invitación expiró');
      }
      if (normalizeEmail(invitation.email) !== email) {
        throw new BadRequestException('El email no coincide con la invitación');
      }
      house = invitation.house;
      roleName = invitation.role;
    } else {
      // Hash de la contraseña de casa
      const hashedHousePassword = await bcrypt.hash(dto.housePassword, 12);

      // Find or create house, loading members to determine admin status
      house = await this.houseRepo.findOne({ where: { name: dto.houseName }, relations: ['members'] });

      if (house) {
        // password column has `select: false`, must be re-selected explicitly
        const houseWithPassword = await this.houseRepo.findOne({
          where: { id: house.id },
          select: ['id', 'password'],
        });
        const validHousePassword = await bcrypt.compare(dto.housePassword, houseWithPassword.password);
        if (!validHousePassword) throw new UnauthorizedException('Contraseña de casa incorrecta');
      } else {
        house = this.houseRepo.create({ name: dto.houseName, password: hashedHousePassword });
        house = await this.houseRepo.save(house);
        house.members = [];

        // Seed default local currency for the new house
        const localCurrencyCode = dto.localCurrencyCode ?? 'CUP';
        const meta = CURRENCY_META[localCurrencyCode] ?? CURRENCY_META['CUP'];
        await this.houseCurrencyRepo.save(
          this.houseCurrencyRepo.create({
            currencyCode: localCurrencyCode,
            currencyName: meta.name,
            symbol: meta.symbol,
            locale: meta.locale,
            isLocal: true,
            house: { id: house.id },
          }),
        );
      }

      // First member becomes house_admin; subsequent members get user role
      const houseMembers = house.members?.length ?? 0;
      isHouseAdmin = houseMembers === 0;
      roleName = isHouseAdmin ? 'house_admin' : 'user';
    }

    const roleToAssign =
      (await this.roleRepo.findOne({ where: { name: roleName }, relations: ['permissions'] })) ||
      (await this.roleRepo.findOne({ where: { name: 'user' }, relations: ['permissions'] }));

    if (!roleToAssign) throw new Error('Rol no encontrado. Contacte al administrador.');

    const newUser = this.userRepo.create({
      name: dto.name,
      email,
      password: hashedPassword,
      roles: [roleToAssign],
      houses: [house],
      activeHouseId: house.id,
      isActive: true,
    });

    const savedUser = await this.userRepo.save(newUser);

    if (invitation) {
      await this.invitationRepo.update(invitation.id, { status: 'accepted' });
    }

    const isAdmin = roleToAssign.name === 'admin' || roleToAssign.name === 'house_admin';
    const token = this.jwtService.sign(
      { sub: savedUser.id, email: savedUser.email, tv: savedUser.tokenVersion ?? 0 },
      { expiresIn: isAdmin ? '24h' : '8h' },
    );

    const { password, tokenVersion, ...result } = savedUser;
    return {
      access_token: token,
      user: {
        ...result,
        roles: [roleToAssign],
        house: { id: house.id, name: house.name },
        houses: [{ id: house.id, name: house.name }],
      },
      isHouseAdmin,
    };
  }

  async login(dto: LoginDto) {
    const user = await this.userRepo.findOne({
      where: { email: emailMatch(dto.email), isActive: true },
      select: ['id', 'email', 'name', 'password', 'isActive', 'tokenVersion', 'activeHouseId', 'plan', 'country'],
      relations: ['roles', 'roles.permissions', 'houses'],
    });
    if (!user) throw new UnauthorizedException('Credenciales inválidas');

    const valid = await bcrypt.compare(dto.password, user.password);
    if (!valid) throw new UnauthorizedException('Credenciales inválidas');

    await this.userRepo.update(user.id, { lastLoginAt: new Date() });

    const isAdmin = user.roles?.some(r => r.name === 'admin');
    const { password, tokenVersion, ...result } = user;
    const token = this.jwtService.sign(
      { sub: user.id, email: user.email, tv: user.tokenVersion ?? 0 },
      { expiresIn: isAdmin ? '24h' : '8h' },
    );

    const activeHouse = isAdmin
      ? null
      : (user.houses?.find(h => h.id === user.activeHouseId) || user.houses?.[0] || null);

    return {
      access_token: token,
      user: {
        ...result,
        country: user.country ?? null,
        modules: modulesForCountry(user.country),
        house: activeHouse ? { id: activeHouse.id, name: activeHouse.name } : null,
        houses: isAdmin ? [] : (user.houses?.map(h => ({ id: h.id, name: h.name })) || []),
      },
    };
  }

  async getProfile(userId: string) {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['roles', 'roles.permissions', 'houses'],
    });

    if (!user) throw new NotFoundException('Usuario no encontrado');

    const isAdmin = user.roles?.some(r => r.name === 'admin');
    if (isAdmin) return { ...toSafeUser(user), house: null, houses: [] };

    const activeHouse =
      user.houses?.find(h => h.id === user.activeHouseId) || user.houses?.[0] || null;

    return {
      ...toSafeUser(user),
      house: activeHouse ? { id: activeHouse.id, name: activeHouse.name } : null,
      houses: user.houses?.map(h => ({ id: h.id, name: h.name })) || [],
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    if (dto.country !== undefined) {
      await this.userRepo.update(userId, { country: dto.country });
    }
    return this.getProfile(userId);
  }

  private hashResetToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.userRepo.findOne({ where: { email: emailMatch(email) } });
    // No revelar si el email existe o no (seguridad)
    if (!user || !user.isActive) return;

    const token = crypto.randomBytes(32).toString('hex');
    const expiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hora

    // Only the hash is stored: a leaked DB row must not be a usable reset link.
    await this.userRepo.update(user.id, { resetToken: this.hashResetToken(token), resetTokenExpiry: expiry });

    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const resetUrl = `${frontendUrl}/reset-password?token=${token}`;

    const sent = await this.notificationsService.sendPasswordReset(user.email, user.name, resetUrl);
    if (!sent) {
      this.logger.warn(`Password reset email failed to send for user ${user.id} — token was created but the user won't receive it`);
    }
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const user = await this.userRepo.findOne({ where: { resetToken: this.hashResetToken(token) },
      select: ['id', 'resetToken', 'resetTokenExpiry'],
    });

    if (!user || !user.resetTokenExpiry || new Date() > user.resetTokenExpiry) {
      throw new BadRequestException('Token inválido o expirado');
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await this.userRepo.update(user.id, {
      password: hashed,
      resetToken: null,
      resetTokenExpiry: null,
      // Invalidates every token issued before the reset.
      tokenVersion: () => '"token_version" + 1',
    });
  }

  async logoutAll(userId: string): Promise<void> {
    await this.userRepo.update(userId, { tokenVersion: () => '"token_version" + 1' });
  }
}
