import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { CreateUserDto, LoginUserDto } from './dto';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { Repository } from 'typeorm';

import { JwtService } from '@nestjs/jwt';
import { JwtPayload } from './interfaces';
import { PasswordHasher } from './password-hasher/password-hasher';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,

    private readonly jwtService: JwtService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async create(createUserDto: CreateUserDto) {
    try {
      const { password, ...userData } = createUserDto;

      const user = this.userRepository.create({
        ...userData,
        password: await this.passwordHasher.hash(password),
      });

      await this.userRepository.save(user);
      delete user.password; // quitar la contraseña de la respuesta de los datos de la tabla

      return {
        ...user,
        token: this.getJwtToken({ id: user.id }),
      };
    } catch (error) {
      this.handleDBErrors(error);
    }
  }

  async login(loginUserDto: LoginUserDto) {
    const { password, email } = loginUserDto;
    const user = await this.userRepository.findOne({
      where: { email },
      select: { email: true, password: true, id: true }, //! OJO! solo recibo lo que pongo en el select
    });
    // Same message for both cases so responses don't reveal which emails exist.
    if (!user) throw new UnauthorizedException('Credentials are not valid');

    // el hash solo sirve para comparar: nunca debe salir en la respuesta
    const { password: passwordHash, ...userData } = user;
    if (!(await this.passwordHasher.compare(password, passwordHash!)))
      throw new UnauthorizedException('Credentials are not valid');
    return {
      ...userData,
      token: this.getJwtToken({ id: user.id }),
    };
  }

  checkAuthStatus(user: User) {
    return {
      ...user,
      token: this.getJwtToken({ id: user.id }),
    };
  }

  private getJwtToken(payload: JwtPayload) {
    const token = this.jwtService.sign(payload);
    return token;
  }

  private handleDBErrors(error: any): never {
    // error.detail would leak Postgres internals (table/column names, values).
    if (error.code === '23505')
      throw new BadRequestException('Email is already registered');

    console.log(error);

    throw new InternalServerErrorException('Please check server logs');
  }
}
