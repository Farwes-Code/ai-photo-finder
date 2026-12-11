import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: jest.Mocked<AuthService>;

  const mockUser = {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'System Admin',
    email: 'admin@aiphotofinder.local',
    role: 'ADMIN' as const,
    createdAt: new Date().toISOString(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: {
            login: jest.fn(),
            refreshTokens: jest.fn(),
            logout: jest.fn(),
            getMe: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue('development'),
          },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
    authService = module.get(AuthService);
  });

  it('should login user and set auth cookies', async () => {
    authService.login.mockResolvedValue({
      user: mockUser,
      accessToken: 'access-jwt',
      refreshToken: 'refresh-jwt',
    });

    const mockRes = {
      cookie: jest.fn(),
      clearCookie: jest.fn(),
    } as unknown as Response;

    const result = await controller.login(
      { email: mockUser.email, password: 'Admin@123456' },
      mockRes,
    );

    expect(result.user.email).toBe(mockUser.email);
    expect(result.accessToken).toBe('access-jwt');
    expect(mockRes.cookie).toHaveBeenCalledTimes(2);
  });

  it('should propagate UnauthorizedException on invalid credentials', async () => {
    authService.login.mockRejectedValue(new UnauthorizedException('Invalid email or password'));

    const mockRes = { cookie: jest.fn() } as unknown as Response;

    await expect(
      controller.login({ email: 'bad@example.com', password: 'wrongpassword' }, mockRes),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should return current user profile on /me', async () => {
    authService.getMe.mockResolvedValue(mockUser);
    const result = await controller.me(mockUser);
    expect(result.id).toBe(mockUser.id);
    expect(result.role).toBe('ADMIN');
  });

  it('should clear cookies on logout', async () => {
    authService.logout.mockResolvedValue(undefined);
    const mockRes = { clearCookie: jest.fn() } as unknown as Response;

    const result = await controller.logout(mockUser, mockRes);
    expect(result.message).toBe('Logged out successfully');
    expect(mockRes.clearCookie).toHaveBeenCalledTimes(2);
  });
});
